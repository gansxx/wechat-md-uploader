import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import util from 'util';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { convertToWeChatHtml } from './converter.js';

const execPromise = util.promisify(exec);

// Configuration - support both naming conventions
const SSH_REMOTE = process.env.SSH_REMOTE || 'root@8.129.228.26';
const APP_ID = process.env.WX_APP_ID || process.env.appid;
const APP_SECRET = process.env.WX_APP_SECRET || process.env.secret;
const THUMB_MEDIA_ID = process.env.WX_THUMB_MEDIA_ID || process.env.thumb_media_id;
const USE_LOCAL_IMAGES = process.env.WX_UPLOAD_LOCAL_IMAGES !== 'false';
const USE_REMOTE_IMAGES = process.env.WX_UPLOAD_REMOTE_IMAGES !== 'false';
const USE_MEDIA_CACHE = process.env.WX_MEDIA_CACHE !== 'false';
const MATERIAL_TYPE = 'image';
const STYLE_NAME = process.env.WX_STYLE || 'cyberpunk';
const ACCESS_TOKEN_TTL_MS = 10 * 60 * 1000;
const MEDIA_CACHE_PATH = process.env.WX_MEDIA_CACHE_PATH || path.resolve(process.cwd(), '.wechat-media-cache.json');

let cachedAccessToken = null;
let cachedAccessTokenExpiry = 0;
let mediaCache = null;
let mediaCacheDirty = false;

// Helper to find a valid thumb_media_id if missing
async function getFallbackThumbId(accessToken) {
  console.log('Searching for existing image material to use as thumbnail...');
  const url = `https://api.weixin.qq.com/cgi-bin/material/batchget_material?access_token=${accessToken}`;
  try {
    const response = await axios.post(url, {
      type: 'image',
      offset: 0,
      count: 1
    });
    
    if (response.data.item && response.data.item.length > 0) {
      const mediaId = response.data.item[0].media_id;
      console.log(`Found existing image material: ${mediaId}`);
      return mediaId;
    } else {
      console.warn('No image materials found in WeChat account.');
      return null;
    }
  } catch (error) {
    console.warn('Failed to fetch image materials:', error.message);
    return null;
  }
}

if (!APP_ID || !APP_SECRET) {
  console.error('Error: appid and secret must be defined in .env');
  process.exit(1);
}

if (!THUMB_MEDIA_ID) {
  console.warn('Warning: thumb_media_id is missing in .env. Will use first content image if available.');
}

/**
 * Convert Obsidian image syntax to standard Markdown image syntax
 * @param {string} markdown
 * @returns {string}
 */
function normalizeMarkdownImages(markdown) {
  return markdown.replace(/!\[\[([^\]]+)\]\]/g, '![]($1)');
}

/**
 * Resolve image path relative to markdown file
 * @param {string} src
 * @param {string} markdownPath
 * @returns {string}
 */
function resolveImagePath(src, markdownPath) {
  if (path.isAbsolute(src)) {
    return src;
  }
  const baseDir = path.dirname(path.resolve(markdownPath));
  return path.resolve(baseDir, src);
}

async function loadMediaCache() {
  if (!USE_MEDIA_CACHE) {
    mediaCache = { version: 1, items: {} };
    return mediaCache;
  }
  if (mediaCache) {
    return mediaCache;
  }
  try {
    const raw = await fs.readFile(MEDIA_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.items) {
      throw new Error('Invalid cache format');
    }
    mediaCache = parsed;
    return mediaCache;
  } catch {
    mediaCache = { version: 1, items: {} };
    return mediaCache;
  }
}

async function saveMediaCache() {
  if (!USE_MEDIA_CACHE || !mediaCacheDirty || !mediaCache) {
    return;
  }
  await fs.writeFile(MEDIA_CACHE_PATH, JSON.stringify(mediaCache, null, 2), 'utf8');
  mediaCacheDirty = false;
}

function getLocalCacheKey(filePath) {
  return `local:${filePath}`;
}

function getRemoteCacheKey(url) {
  return `remote:${url}`;
}

async function downloadRemoteImage(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download image: ${url} (${response.status})`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const parsedUrl = new URL(url);
  const contentType = response.headers.get('content-type') || '';
  let ext = path.extname(parsedUrl.pathname);
  if (!ext) {
    if (contentType.includes('image/png')) {
      ext = '.png';
    } else if (contentType.includes('image/jpeg') || contentType.includes('image/jpg')) {
      ext = '.jpg';
    } else if (contentType.includes('image/gif')) {
      ext = '.gif';
    } else {
      throw new Error(`Unsupported remote image content-type: ${contentType}`);
    }
  }
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wechat-img-'));
  const filePath = path.join(tempDir, `remote${ext}`);
  await fs.writeFile(filePath, buffer);
  return {
    filePath,
    cleanup: async () => {
      try {
        await fs.unlink(filePath);
        await fs.rmdir(tempDir);
      } catch {
        // best-effort cleanup
      }
    }
  };
}

/**
 * Upload image to WeChat permanent material library
 * @param {string} accessToken
 * @param {string} filePath
 * @returns {Promise<{ mediaId: string, url: string }>}
 */
async function uploadImageToMaterial(accessToken, filePath) {
  const url = `https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${accessToken}&type=${MATERIAL_TYPE}`;
  const fileBuffer = await fs.readFile(filePath);
  const fileName = path.basename(filePath);
  const form = new FormData();
  form.append('media', new Blob([fileBuffer]), fileName);

  const response = await fetch(url, {
    method: 'POST',
    body: form
  });

  const data = await response.json();
  if (data.errcode && data.errcode !== 0) {
    throw new Error(`WeChat Material Upload Error: ${data.errmsg} (${data.errcode})`);
  }
  if (!data.media_id || !data.url) {
    throw new Error(`Unexpected material upload response: ${JSON.stringify(data)}`);
  }

  return {
    mediaId: data.media_id,
    url: data.url
  };
}

/**
 * Upload images and replace src with WeChat URL
 * @param {string} html
 * @param {string} accessToken
 * @param {string} markdownPath
 * @returns {Promise<{ html: string, firstImageMediaId: string | null }>}
 */
async function uploadAndReplaceImages(html, accessToken, markdownPath) {
  const $ = cheerio.load(html, { decodeEntities: false });
  const images = $('img').toArray();
  if (images.length === 0) {
    return { html, firstImageMediaId: null };
  }

  console.log(`Found ${images.length} image(s) in content. Uploading to WeChat material library...`);
  const cache = await loadMediaCache();
  let firstImageMediaId = null;

  for (const img of images) {
    const $img = $(img);
    const src = $img.attr('src');
    if (!src) {
      continue;
    }
    if (/^https?:\/\//i.test(src) || /^data:/i.test(src)) {
      if (!USE_REMOTE_IMAGES || /^data:/i.test(src)) {
        continue;
      }
      const cacheKey = getRemoteCacheKey(src);
      const cached = cache.items[cacheKey];
      if (cached && cached.url && cached.mediaId) {
        $img.attr('src', cached.url);
        if (!firstImageMediaId) {
          firstImageMediaId = cached.mediaId;
        }
        continue;
      }

      console.log(`Downloading remote image: ${src}`);
      const { filePath: tempPath, cleanup } = await downloadRemoteImage(src);
      try {
        console.log(`Uploading image: ${tempPath}`);
        const { mediaId, url } = await uploadImageToMaterial(accessToken, tempPath);
        $img.attr('src', url);
        if (!firstImageMediaId) {
          firstImageMediaId = mediaId;
        }
        cache.items[cacheKey] = {
          mediaId,
          url,
          source: 'remote',
          updatedAt: new Date().toISOString()
        };
        mediaCacheDirty = true;
      } finally {
        await cleanup();
      }
      continue;
    }

    if (!USE_LOCAL_IMAGES) {
      continue;
    }

    const resolvedPath = resolveImagePath(src, markdownPath);
    try {
      await fs.access(resolvedPath);
    } catch {
      throw new Error(`Image file not found: ${resolvedPath}`);
    }

    const stats = await fs.stat(resolvedPath);
    const cacheKey = getLocalCacheKey(resolvedPath);
    const cached = cache.items[cacheKey];
    if (cached && cached.url && cached.mediaId && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) {
      $img.attr('src', cached.url);
      if (!firstImageMediaId) {
        firstImageMediaId = cached.mediaId;
      }
      continue;
    }

    console.log(`Uploading image: ${resolvedPath}`);
    const { mediaId, url } = await uploadImageToMaterial(accessToken, resolvedPath);
    $img.attr('src', url);
    if (!firstImageMediaId) {
      firstImageMediaId = mediaId;
    }
    cache.items[cacheKey] = {
      mediaId,
      url,
      source: 'local',
      mtimeMs: stats.mtimeMs,
      size: stats.size,
      updatedAt: new Date().toISOString()
    };
    mediaCacheDirty = true;
  }

  await saveMediaCache();
  return { html: $('body').html() || $.html(), firstImageMediaId };
}

/**
 * Get Access Token via SSH from remote server
 */
async function getAccessToken() {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessTokenExpiry > now) {
    console.log('Using cached access token.');
    console.log(`Cache valid until: ${new Date(cachedAccessTokenExpiry).toISOString()}`);
    return cachedAccessToken;
  }

  console.log(`Fetching access token via SSH from ${SSH_REMOTE}...`);
  
  // Construct curl command to run on remote
  const curlCmd = `curl -s -G -d "grant_type=client_credential" -d "appid=${APP_ID}" -d "secret=${APP_SECRET}" "https://api.weixin.qq.com/cgi-bin/token"`;
  
  // Construct SSH command
  const sshCmd = `ssh ${SSH_REMOTE} '${curlCmd}'`;
  
  try {
    const { stdout, stderr } = await execPromise(sshCmd);
    
    // Attempt to find JSON in the output (in case of ssh banners)
    const jsonMatch = stdout.match(/\{[\s\S]*\}/);
    const jsonStr = jsonMatch ? jsonMatch[0] : stdout;

    try {
      const data = JSON.parse(jsonStr);
      if (data.errcode) {
        throw new Error(`WeChat API Error: ${data.errmsg} (${data.errcode})`);
      }
      if (!data.access_token) {
        throw new Error('No access_token in response');
      }
      cachedAccessToken = data.access_token;
      cachedAccessTokenExpiry = Date.now() + ACCESS_TOKEN_TTL_MS;
      return cachedAccessToken;
    } catch (parseError) {
      console.error('Failed to parse remote response:', stdout);
      if (stderr) console.error('SSH stderr:', stderr);
      throw parseError;
    }
  } catch (error) {
    console.error('SSH command failed:', error.message);
    throw error;
  }
}

/**
 * Upload content to WeChat Draft
 */
async function pushDraft(html, accessToken, thumbId) {
  const args = process.argv.slice(2);
  const titleArg = args[1];
  const authorArg = args[2];
  const resolvedTitle = titleArg || 'Test Upload ' + new Date().toISOString();
  const resolvedAuthor = authorArg || 'Opencode';
  console.log('Uploading draft to WeChat...');
  const url = `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${accessToken}`;
  
  const article = {
    title: resolvedTitle,
    author: resolvedAuthor,
    digest: 'This is a test upload from the standalone script.',
    content: html,
    thumb_media_id: thumbId,
    need_open_comment: 0,
    only_fans_can_comment: 0
  };

  try {
    const response = await axios.post(url, {
      articles: [article]
    });

    if (response.data.errcode && response.data.errcode !== 0) {
      throw new Error(`WeChat Upload Error: ${response.data.errmsg} (${response.data.errcode})`);
    }

    return response.data;
  } catch (error) {
    console.error('Upload failed:', error.message);
    if (error.response) {
      console.error('Response data:', error.response.data);
    }
    throw error;
  }
}

/**
 * Verify Upload by listing drafts
 */
async function verifyUpload(accessToken) {
  console.log('Verifying upload by fetching recent drafts...');
  const url = `https://api.weixin.qq.com/cgi-bin/draft/batchget?access_token=${accessToken}`;
  
  try {
    const response = await axios.post(url, {
      offset: 0,
      count: 5,
      no_content: 1 // 1=don't return content to save bandwidth
    });

    if (response.data.errcode && response.data.errcode !== 0) {
      throw new Error(`WeChat BatchGet Error: ${response.data.errmsg} (${response.data.errcode})`);
    }

    console.log('Recent Drafts:', JSON.stringify(response.data.item, null, 2));
    return response.data;
  } catch (error) {
    console.error('Verification failed:', error.message);
  }
}

/**
 * Main function
 */
async function main() {
  const args = process.argv.slice(2);
  const filePath = args[0] || 'test.md';
  
  try {
    // 1. Read and Convert Markdown
    console.log(`Reading file: ${filePath}`);
    const rawMarkdown = await fs.readFile(filePath, 'utf8');
    const markdown = normalizeMarkdownImages(rawMarkdown);
    let html = await convertToWeChatHtml(markdown, { style: STYLE_NAME });
    console.log('Conversion successful.');

    // 2. Get Access Token (Remote)
    const accessToken = await getAccessToken();
    console.log('Access token retrieved successfully.');

    // 2.2 Upload images and replace URLs
    const imageResult = await uploadAndReplaceImages(html, accessToken, filePath);
    html = imageResult.html;
    console.log('Image upload and replacement completed.');

    // 2.5 Resolve Thumb Media ID
    let thumbId = THUMB_MEDIA_ID;
    if (!thumbId) {
       if (imageResult.firstImageMediaId) {
         thumbId = imageResult.firstImageMediaId;
       }
    }
    if (!thumbId) {
       thumbId = await getFallbackThumbId(accessToken);
       if (!thumbId) {
         throw new Error('Missing thumb_media_id in .env and could not find any existing images in WeChat account.');
       }
    }

    // 3. Upload
    const result = await pushDraft(html, accessToken, thumbId);
    console.log('Upload successful!');
    console.log('Media ID:', result.media_id);

    // 4. Wait a moment then Verify
    console.log('Waiting 2 seconds before verification...');
    await new Promise(resolve => setTimeout(resolve, 2000));
    await verifyUpload(accessToken);
    
  } catch (error) {
    console.error('Process failed:', error.message);
    process.exit(1);
  }
}

main();
