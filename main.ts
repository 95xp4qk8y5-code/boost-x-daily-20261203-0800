import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ParsedPost {
  url: string;
  host: string;
  handle: string;
  statusId: string;
}

export interface ValidatedManifest {
  handle: string;
  posts: ParsedPost[];
  rawBytes: Buffer;
}

const MAX_POSTS = 4;
const ALLOWED_HOSTS = new Set(['x.com', 'twitter.com']);
const STATUS_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/([0-9]{10,25})$/;
const FORBIDDEN_HANDLES = new Set(['makefunai']);

export function parsePostUrl(rawUrl: unknown, index: number): ParsedPost {
  if (typeof rawUrl !== 'string') {
    throw new Error(`posts[${index}] must be a string`);
  }
  if (rawUrl !== rawUrl.trim()) {
    throw new Error(`posts[${index}] must not contain leading or trailing whitespace`);
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`posts[${index}] is not a valid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`posts[${index}] must use https: ${rawUrl}`);
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error(`posts[${index}] must not specify credentials or a custom port: ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    throw new Error(`posts[${index}] host must be x.com or twitter.com: ${rawUrl}`);
  }
  if (parsed.search || parsed.hash) {
    throw new Error(`posts[${index}] must not include query parameters or hash: ${rawUrl}`);
  }

  const match = STATUS_PATH_RE.exec(parsed.pathname);
  if (!match) {
    throw new Error(`posts[${index}] path must match /<handle>/status/<digits> with no trailing slash: ${rawUrl}`);
  }

  const [, handle, statusId] = match;
  if (FORBIDDEN_HANDLES.has(handle.toLowerCase())) {
    throw new Error(`posts[${index}] cannot belong to @${handle}`);
  }
  const canonical = `https://${host}/${handle}/status/${statusId}`;
  if (rawUrl !== canonical) {
    throw new Error(`posts[${index}] is not in canonical form (${canonical}): ${rawUrl}`);
  }

  return { url: rawUrl, host, handle, statusId };
}

export function validateManifestBytes(rawBytes: Buffer): ValidatedManifest {
  if (rawBytes.length >= 3 && rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf) {
    throw new Error('POSTS.json must not include a UTF-8 BOM');
  }

  let doc: unknown;
  try {
    doc = JSON.parse(rawBytes.toString('utf8'));
  } catch (err) {
    throw new Error(`POSTS.json is not valid JSON: ${(err as Error).message}`);
  }

  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
    throw new Error('POSTS.json must be a top-level JSON object');
  }

  const record = doc as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1 || keys[0] !== 'posts') {
    throw new Error(`POSTS.json must contain only the "posts" key (got: ${keys.join(', ')})`);
  }

  if (!Array.isArray(record.posts)) {
    throw new Error('POSTS.json "posts" field must be an array');
  }
  if (record.posts.length < 1 || record.posts.length > MAX_POSTS) {
    throw new Error(`POSTS.json must list between 1 and ${MAX_POSTS} posts (got ${record.posts.length})`);
  }

  const parsedPosts: ParsedPost[] = [];
  const seenIds = new Set<string>();
  let canonicalHandle: string | null = null;

  for (let i = 0; i < record.posts.length; i += 1) {
    const entry = parsePostUrl(record.posts[i], i);
    const normalizedHandle = entry.handle.toLowerCase();
    if (canonicalHandle === null) {
      canonicalHandle = normalizedHandle;
    } else if (normalizedHandle !== canonicalHandle) {
      throw new Error(
        `posts[${i}] handle @${entry.handle} does not match earlier handle @${canonicalHandle}`,
      );
    }

    if (seenIds.has(entry.statusId)) {
      throw new Error(`posts[${i}] duplicates status ID ${entry.statusId}`);
    }
    seenIds.add(entry.statusId);
    parsedPosts.push(entry);
  }

  return {
    handle: canonicalHandle as string,
    posts: parsedPosts,
    rawBytes,
  };
}

export function emitValidatedPosts(botDir: string, outputDir: string): ValidatedManifest {
  const srcPath = join(botDir, 'POSTS.json');
  const rawBytes = readFileSync(srcPath);
  const manifest = validateManifestBytes(rawBytes);
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'POSTS.json'), manifest.rawBytes);
  return manifest;
}

function isDirectEntrypoint(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectEntrypoint()) {
  const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  try {
    emitValidatedPosts(botDir, outputDir);
  } catch (err) {
    console.error(`Failed to validate or write POSTS.json from ${botDir}: ${(err as Error).message}`);
    process.exit(1);
  }
}
