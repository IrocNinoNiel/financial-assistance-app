import fs from "fs/promises";
import path from "path";

const ZIP = [0x50, 0x4b];
const JPEG = [0xff, 0xd8, 0xff];

/** The first bytes every real file of that type starts with. */
const SIGNATURES: Record<string, number[]> = {
  ".pdf": [0x25, 0x50, 0x44, 0x46],
  ".png": [0x89, 0x50, 0x4e, 0x47],
  ".jpg": JPEG,
  ".jpeg": JPEG,
  ".doc": [0xd0, 0xcf, 0x11, 0xe0],
  ".docx": ZIP,
};

/** True when the saved file really is the type its name says. */
export const contentMatchesType = async (filePath: string): Promise<boolean> => {
  const signature = SIGNATURES[path.extname(filePath).toLowerCase()];
  if (!signature) return false;
  const file = await fs.open(filePath);
  try {
    const start = Buffer.alloc(signature.length);
    await file.read(start, 0, start.length, 0);
    return start.equals(Buffer.from(signature));
  } finally {
    await file.close();
  }
};
