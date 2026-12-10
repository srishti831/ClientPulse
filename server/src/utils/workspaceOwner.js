export function isWorkspaceOwner(userId, ownerId) {
  return userId != null && ownerId != null && userId.toString() === ownerId.toString();
}
