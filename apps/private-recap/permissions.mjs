// GitHub grants read-only metadata automatically. Existing installations can
// keep the PR-only experience until their owner approves Contents.
export const requested = Object.freeze({pull_requests:"read",contents:"read"});

export function readOnly(permissions, requireContents=false) {
  return permissions?.pull_requests === "read" &&
    (!requireContents || permissions.contents === "read") &&
    Object.entries(permissions).every(([key,value])=>
      (key === "metadata" || Object.hasOwn(requested,key)) && value === "read");
}
