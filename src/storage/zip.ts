import archiver from "archiver";
import fs from "node:fs";
import path from "node:path";

/** Zips a variant's PNGs into the deliverable. Resolves once the file is closed. */
export function zipSlides(imagePaths: string[], outFile: string): Promise<number> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });

    const output = fs.createWriteStream(outFile);
    const archive = archiver("zip", { zlib: { level: 6 } });

    output.on("close", () => resolve(archive.pointer()));
    output.on("error", reject);
    archive.on("error", reject);
    // Missing-file warnings are real problems here — every slide must be present.
    archive.on("warning", reject);

    archive.pipe(output);
    for (const image of imagePaths) {
      archive.file(image, { name: path.basename(image) });
    }
    void archive.finalize();
  });
}
