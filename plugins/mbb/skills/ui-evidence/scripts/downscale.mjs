#!/usr/bin/env node
// Downscale evidence screenshots before attaching them to a PR.
// GitHub stores uploaded bytes as-is and never resizes server-side, so an image
// is only small if it is small on disk.
//
// usage:
//   node downscale.mjs [--scale 50 | --width 640] [--in-place] [--out <dir>]
//                      [--force] <file...>
//
// --scale <pct>   target width as a percentage of the source width (default 50)
// --width <px>    target width in pixels; aspect ratio follows
// --in-place      overwrite the source and keep <name>.orig.<ext> beside it
// --out <dir>     write <dir>/<name>.<ext> instead of <name>@50pct.<ext>
// --force         redo work whose output already exists and is newer

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function usage(code = 2) {
  console.error(
    "usage: downscale.mjs [--scale <pct>] [--width <px>] [--in-place] [--out <dir>] [--force] <file...>",
  );
  process.exit(code);
}

const args = process.argv.slice(2);
const opts = { scale: 50, width: null, inPlace: false, out: null, force: false };
const files = [];

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--scale") opts.scale = Number(args[++i]);
  else if (a === "--width") opts.width = Number(args[++i]);
  else if (a === "--in-place") opts.inPlace = true;
  else if (a === "--out") opts.out = args[++i];
  else if (a === "--force") opts.force = true;
  else if (a === "-h" || a === "--help") usage(0);
  else if (a.startsWith("-")) usage();
  else files.push(a);
}

if (files.length === 0) usage();
if (opts.width !== null && !(opts.width > 0)) usage();
if (opts.width === null && !(opts.scale > 0 && opts.scale < 100)) usage();
if (opts.inPlace && opts.out) {
  console.error("--in-place and --out are mutually exclusive");
  process.exit(2);
}

function has(cmd) {
  try {
    execFileSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const backend = has("magick") ? "magick" : has("sips") ? "sips" : null;
if (!backend) {
  console.error("need ImageMagick (magick) or macOS sips on PATH");
  process.exit(2);
}

function dimensions(file) {
  const out =
    backend === "magick"
      ? execFileSync("magick", ["identify", "-format", "%w %h", file], {
          encoding: "utf8",
        })
      : execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", file], {
          encoding: "utf8",
        });
  const [width, height] =
    backend === "magick"
      ? out.trim().split(/\s+/).map(Number)
      : [
          Number(out.match(/pixelWidth:\s*(\d+)/)?.[1]),
          Number(out.match(/pixelHeight:\s*(\d+)/)?.[1]),
        ];
  return { width, height };
}

function resize(input, output, width) {
  if (backend === "magick") {
    execFileSync("magick", [input, "-resize", `${width}x`, "-strip", output]);
  } else {
    execFileSync("sips", ["--resampleWidth", String(width), input, "--out", output], {
      stdio: "ignore",
    });
  }
}

function targetWidth(sourceWidth) {
  return opts.width !== null
    ? opts.width
    : Math.round((sourceWidth * opts.scale) / 100);
}

const written = [];
let failed = 0;

for (const raw of files) {
  const input = resolve(raw);
  if (!existsSync(input)) {
    console.error(`skip ${raw}: no such file`);
    failed++;
    continue;
  }
  if (!IMAGE_EXT.has(extname(input).toLowerCase())) {
    console.error(`skip ${raw}: not an image`);
    failed++;
    continue;
  }

  const ext = extname(input);
  const stem = basename(input, ext);
  const before = dimensions(input);
  const width = targetWidth(before.width);

  let output;
  if (opts.inPlace) {
    const backup = join(dirname(input), `${stem}.orig${ext}`);
    // Re-derive from the untouched backup when one is already there.
    const source = existsSync(backup) && !opts.force ? backup : input;
    if (!existsSync(backup)) copyFileSync(input, backup);
    const tmp = join(dirname(input), `${stem}.resize${ext}`);
    resize(source, tmp, targetWidth(dimensions(source).width));
    renameSync(tmp, input);
    output = input;
  } else {
    const dir = opts.out ? resolve(opts.out) : dirname(input);
    mkdirSync(dir, { recursive: true });
    output = join(dir, opts.out ? `${stem}${ext}` : `${stem}@${opts.scale}pct${ext}`);
    if (!opts.force && existsSync(output) && statSync(output).mtimeMs >= statSync(input).mtimeMs) {
      written.push(output);
      continue;
    }
    resize(input, output, width);
  }

  const after = dimensions(output);
  console.error(`${output} ${before.width}x${before.height} -> ${after.width}x${after.height}`);
  written.push(output);
}

for (const file of written) console.log(file);
process.exit(failed > 0 ? 1 : 0);
