import { build } from "esbuild";
import { HtmlBasePlugin } from "@11ty/eleventy";
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { surprisePieceIds } from "./src/assets/js/home/config.js";

const source = (path) => fileURLToPath(new URL(path, import.meta.url));
const scripts = [
  { entry: "./src/assets/js/site.js", destination: "./src/assets/js/site.bundle.js", format: "iife" },
  { entry: "./src/assets/js/home/index.js", destination: "./src/assets/js/home.bundle.js", format: "esm" },
];

async function bundleScript({ entry, destination, format }) {
  const bundlePath = source(destination);
  const result = await build({
    entryPoints: [source(entry)],
    outfile: bundlePath,
    bundle: true,
    format,
    platform: "browser",
    target: "es2020",
    minify: true,
    write: false
  });
  const bundle = result.outputFiles[0].contents;
  const previous = await readFile(bundlePath).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!previous || !previous.equals(bundle)) await writeFile(bundlePath, bundle);
}

export default function (eleventyConfig) {
  eleventyConfig.addPlugin(HtmlBasePlugin);
  eleventyConfig.addFilter("inlineLogo", (name, section) => {
    if (!/^[a-z0-9-]+$/.test(name) || !["resume", "education"].includes(section)) {
      throw new Error(`Invalid inline logo: ${section}/${name}`);
    }

    const path = fileURLToPath(new URL(`./src/assets/images/${section}/${name}.svg`, import.meta.url));
    const svg = readFileSync(path, "utf8");
    return svg.replace("<svg ", '<svg class="inline-logo" aria-hidden="true" focusable="false" ');
  });
  eleventyConfig.addGlobalData("physicsPlayground", () => process.env.ELEVENTY_RUN_MODE === "serve");
  eleventyConfig.addGlobalData("homeEmojiPieceIds", surprisePieceIds);
  eleventyConfig.on("eleventy.before", () => Promise.all(scripts.map(bundleScript)));
  eleventyConfig.addWatchTarget("./src/assets/js/home/");

  eleventyConfig.addPassthroughCopy("src/assets");
  return {
    dir: { input: "src", includes: "_includes", data: "_data", output: "_site" },
    templateFormats: ["njk"],
    htmlTemplateEngine: "njk"
  };
}
