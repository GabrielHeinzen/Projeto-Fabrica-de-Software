const multer = require("multer");

const receber = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 25 * 1024 * 1024, fields: 4, fieldSize: 1024 },
}).single("documento");

function validarUpload(req, res, next) {
  receber(req, res, (err) => {
    if (err) return res.status(400).json({ mensagem: "Envie um arquivo de até 25 MB." });
    const f = req.file;
    if (f) {
      const pdf = f.mimetype === "application/pdf" && /\.pdf$/i.test(f.originalname) &&
        f.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"));
      const jpg = f.mimetype === "image/jpeg" && /\.jpe?g$/i.test(f.originalname) &&
        f.buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
      if (!pdf && !jpg) return res.status(400).json({ mensagem: "Envie um PDF ou JPG válido." });
    }
    next();
  });
}

module.exports = validarUpload;
