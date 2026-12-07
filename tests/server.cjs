const http = require("node:http");
const path = require("node:path");
const { readFile } = require("node:fs/promises");

const root = path.resolve(__dirname, "..");
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".mp3": "audio/mpeg",
  ".png": "image/png"
};

http.createServer(async (request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  const file = path.resolve(root, pathname === "/" ? "index.html" : `.${pathname}`);
  const contentType = mimeTypes[path.extname(file)];
  if (!file.startsWith(`${root}${path.sep}`) || !contentType) {
    response.writeHead(404).end();
    return;
  }

  try {
    const data = await readFile(file);
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": data.length,
      "Cache-Control": "no-store"
    });
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
}).listen(4173, "127.0.0.1");
