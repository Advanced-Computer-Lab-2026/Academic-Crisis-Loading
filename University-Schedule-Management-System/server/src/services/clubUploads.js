import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";

// CVs are stored on disk in server/uploads/club-cvs (add "uploads/" to .gitignore).
export const CV_DIR = path.resolve(process.cwd(), "uploads", "club-cvs");
const ALLOWED = new Set([".pdf", ".doc", ".docx"]);
export const MAX_CV_BYTES = 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination(req, file, cb) {
    fs.mkdirSync(CV_DIR, { recursive: true });
    cb(null, CV_DIR);
  },
  filename(req, file, cb) {
    cb(null, `${Date.now()}-${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_CV_BYTES, files: 1 },
  fileFilter(req, file, cb) {
    if (!ALLOWED.has(path.extname(file.originalname).toLowerCase())) {
      return cb(new Error("The CV must be a PDF, DOC or DOCX file"));
    }
    cb(null, true);
  }
});

// Express middleware: reads one file field called "cv" and turns upload errors into a 400 response.
export function uploadCv(req, res, next) {
  upload.single("cv")(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE" ? "The CV is too large (5 MB maximum)" : err.message;
    res.status(400).json({ message });
  });
}

export function removeCvFile(storedName) {
  if (!storedName) return;
  fs.promises.unlink(path.join(CV_DIR, path.basename(storedName))).catch(() => {});
}

export const cvPath = (storedName) => path.join(CV_DIR, path.basename(storedName));
