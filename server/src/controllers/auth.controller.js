import jwt from "jsonwebtoken";
import { getJwtExpiry, getJwtSecret, JWT_ISSUER } from "../config/auth.js";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import WorkspaceInvitation from "../models/WorkspaceInvitation.js";
import { isValidEmail, isValidPassword } from "../utils/authValidation.js";

export function publicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    workspaceId: user.workspace?.toString() ?? null,
  };
}

function publicWorkspace(workspace) {
  return {
    id: workspace._id.toString(),
    companyName: workspace.companyName,
    workspaceName: workspace.workspaceName,
    owner: workspace.owner.toString(),
    createdAt: workspace.createdAt,
  };
}

async function ensureWorkspaceForUser(user) {
  if (user.workspace) return;

  let workspace = await Workspace.findOne({ owner: user._id });
  if (!workspace) {
    try {
      workspace = await Workspace.create({
        companyName: user.name,
        workspaceName: user.name,
        owner: user._id,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      workspace = await Workspace.findOne({ owner: user._id });
      if (!workspace) throw error;
    }
  }

  user.workspace = workspace._id;
  await user.save();
}

export function createAuthToken(user) {
  return jwt.sign(
    { role: user.role, tokenVersion: user.tokenVersion ?? 0 },
    getJwtSecret(),
    {
      algorithm: "HS256",
      subject: user._id.toString(),
      issuer: JWT_ISSUER,
      expiresIn: getJwtExpiry(),
    },
  );
}

export async function register(request, response, next) {
  try {
    const { name, email, password, companyName, workspaceName } = request.body ?? {};

    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !name.trim() ||
      !email.trim() ||
      !password.trim()
    ) {
      return response.status(400).json({
        status: "error",
        message: "Name, email, and password are required.",
      });
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedName.length > 120 || !isValidEmail(normalizedEmail)) {
      return response.status(400).json({
        status: "error",
        message: "Enter a valid name and email address.",
      });
    }

    if (
      (companyName !== undefined &&
        (typeof companyName !== "string" || !companyName.trim())) ||
      (workspaceName !== undefined &&
        (typeof workspaceName !== "string" || !workspaceName.trim()))
    ) {
      return response.status(400).json({
        status: "error",
        message: "Company and workspace names must be non-empty strings when provided.",
      });
    }

    const normalizedCompanyName = companyName?.trim() || normalizedName;
    const normalizedWorkspaceName = workspaceName?.trim() || normalizedCompanyName;

    if (normalizedCompanyName.length > 160 || normalizedWorkspaceName.length > 120) {
      return response.status(400).json({
        status: "error",
        message: "Company name must be at most 160 characters and workspace name at most 120.",
      });
    }

    if (!isValidPassword(password)) {
      return response.status(400).json({
        status: "error",
        message: "Password must be at least 8 characters and no more than 72 UTF-8 bytes.",
      });
    }

    getJwtSecret();

    const pendingInvitation = await WorkspaceInvitation.exists({
      email: normalizedEmail,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (pendingInvitation) {
      return response.status(409).json({
        status: "error",
        message: "A workspace invitation exists for this email. Accept the invitation instead.",
      });
    }

    const existingUser = await User.exists({ email: normalizedEmail });
    if (existingUser) {
      return response.status(409).json({
        status: "error",
        message: "An account with this email already exists.",
      });
    }

    const user = new User({
      name: normalizedName,
      email: normalizedEmail,
      password,
      role: "admin",
    });
    let workspace;

    try {
      await user.save();

      workspace = new Workspace({
        companyName: normalizedCompanyName,
        workspaceName: normalizedWorkspaceName,
        owner: user._id,
      });
      await workspace.save();

      user.workspace = workspace._id;
      await user.save();
    } catch (error) {
      const cleanup = [User.deleteOne({ _id: user._id })];
      if (workspace?._id) {
        cleanup.push(Workspace.deleteOne({ _id: workspace._id }));
      }
      await Promise.allSettled(cleanup);
      throw error;
    }

    return response.status(201).json({
      message: "Registration successful.",
      user: publicUser(user),
      workspace: publicWorkspace(workspace),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return response.status(409).json({
        status: "error",
        message: "An account with this email already exists.",
      });
    }

    if (error?.name === "ValidationError") {
      return response.status(400).json({
        status: "error",
        message: "The account details are invalid.",
      });
    }

    return next(error);
  }
}

export async function login(request, response, next) {
  try {
    const { email, password } = request.body ?? {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password.trim()
    ) {
      return response.status(400).json({
        status: "error",
        message: "Email and password are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      return response.status(400).json({
        status: "error",
        message: "Enter a valid email address.",
      });
    }

    getJwtSecret();

    const user = await User.findOne({ email: normalizedEmail }).select("+password");
    const passwordMatches = user ? await user.comparePassword(password) : false;

    if (!user || !passwordMatches) {
      return response.status(401).json({
        status: "error",
        message: "Invalid email or password.",
      });
    }

    await ensureWorkspaceForUser(user);

    return response.status(200).json({
      message: "Login successful.",
      token: createAuthToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    return next(error);
  }
}

export function currentUser(request, response) {
  return response.status(200).json({
    user: publicUser(request.user),
  });
}

export async function updateProfile(request, response, next) {
  const body = request.body ?? {};
  const allowedFields = ["name", "email"];
  if (Object.keys(body).some((field) => !allowedFields.includes(field))) {
    return response.status(400).json({
      status: "error",
      message: "Only name and email can be changed here.",
    });
  }

  const values = {};
  if (Object.hasOwn(body, "name")) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) {
      return response.status(400).json({ status: "error", message: "Name is required and must be at most 120 characters." });
    }
    values.name = body.name.trim();
  }
  if (Object.hasOwn(body, "email")) {
    if (typeof body.email !== "string") {
      return response.status(400).json({ status: "error", message: "Enter a valid email address." });
    }
    const email = body.email.trim().toLowerCase();
    if (!isValidEmail(email)) {
      return response.status(400).json({ status: "error", message: "Enter a valid email address." });
    }
    values.email = email;
  }
  if (!Object.keys(values).length) {
    return response.status(400).json({ status: "error", message: "Provide a name or email to update." });
  }

  try {
    if (values.email && values.email !== request.user.email) {
      const existingUser = await User.exists({
        email: values.email,
        _id: { $ne: request.user._id },
      });
      if (existingUser) {
        return response.status(409).json({
          status: "error",
          message: "An account with this email already exists.",
        });
      }
    }

    const user = await User.findByIdAndUpdate(
      request.user._id,
      { $set: values },
      { returnDocument: "after", runValidators: true },
    ).select("_id name email role workspace");
    if (!user) return response.status(404).json({ status: "error", message: "Account not found." });
    return response.status(200).json({ message: "Account details updated.", user: publicUser(user) });
  } catch (error) {
    if (error?.code === 11000) {
      return response.status(409).json({ status: "error", message: "An account with this email already exists." });
    }
    return next(error);
  }
}

export async function changePassword(request, response, next) {
  const { currentPassword, newPassword } = request.body ?? {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword) {
    return response.status(400).json({ status: "error", message: "Current password and new password are required." });
  }
  if (!isValidPassword(newPassword)) {
    return response.status(400).json({ status: "error", message: "New password must be at least 8 characters and no more than 72 UTF-8 bytes." });
  }

  try {
    const user = await User.findById(request.user._id).select("+password");
    if (!user) return response.status(404).json({ status: "error", message: "Account not found." });
    if (!(await user.comparePassword(currentPassword))) {
      return response.status(400).json({ status: "error", message: "Current password is incorrect." });
    }
    if (await user.comparePassword(newPassword)) {
      return response.status(400).json({ status: "error", message: "Choose a new password different from your current password." });
    }
    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();
    return response.status(200).json({
      message: "Password changed successfully. Other sessions have been signed out.",
      token: createAuthToken(user),
    });
  } catch (error) {
    return next(error);
  }
}
