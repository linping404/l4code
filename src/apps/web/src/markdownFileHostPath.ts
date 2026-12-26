import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import { formatFilePathPosition, resolvePathLinkTarget } from "@t3tools/shared/fileLinks";
import { isHostPath, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { parseUrl } from "@t3tools/shared/url";

import { isLoopbackHostname } from "./environments/primary/target";
import type { MarkdownFileLinkMeta } from "./markdown-links";

interface MarkdownFileHostPath {
  absolutePath: string;
  matched: boolean;
}

/** The system handler can launch arbitrary files. Only hand it a local HTML document. */
export function isLocalHtmlFile(path: string): boolean {
  return (
    isHostPath(path) &&
    !/^[\\/]{2}/.test(path) &&
    !path.replace(/^[a-z]:/i, "").includes(":") &&
    !/[\r\n\0]/.test(path) &&
    /\.html?$/i.test(path)
  );
}

/** A desktop primary can be on another host, and an SSH forward can have a loopback address. */
export function isLocalHtmlHandlerConnection(
  connection: Pick<PreparedConnection, "target" | "httpBaseUrl" | "socketUrl"> | null,
): boolean {
  if (
    !connection ||
    (connection.target._tag !== "PrimaryConnectionTarget" &&
      connection.target._tag !== "BearerConnectionTarget")
  )
    return false;
  const http = parseUrl(connection.httpBaseUrl);
  const socket = parseUrl(connection.socketUrl);
  return (
    !!http && !!socket && isLoopbackHostname(http.hostname) && isLoopbackHostname(socket.hostname)
  );
}

export async function resolveMarkdownFileHostPath(input: {
  meta: MarkdownFileLinkMeta;
  cwd: string | undefined;
  findWorkspaceMatch: (workspaceRelativePath: string) => Promise<string | null>;
}) {
  const { meta, cwd } = input;
  const match =
    meta.workspaceLookupPath && cwd
      ? await input.findWorkspaceMatch(meta.workspaceLookupPath)
      : null;
  return match && cwd
    ? { absolutePath: resolvePathLinkTarget(match, cwd), matched: true }
    : { absolutePath: meta.filePath, matched: false };
}

export function markdownFileEditorTarget(
  meta: MarkdownFileLinkMeta,
  hostPath: MarkdownFileHostPath,
) {
  return hostPath.matched
    ? formatFilePathPosition({ ...meta, path: hostPath.absolutePath })
    : meta.targetPath;
}

export function markdownFileCopyPaths(
  meta: MarkdownFileLinkMeta,
  hostPath: MarkdownFileHostPath,
  cwd: string | undefined,
) {
  const fullPath = markdownFileEditorTarget(meta, hostPath);
  return {
    fullPath,
    relativePath: formatFilePathPosition({
      ...meta,
      path: workspaceRelativeFilePath(hostPath.absolutePath, cwd) ?? hostPath.absolutePath,
    }),
  };
}
