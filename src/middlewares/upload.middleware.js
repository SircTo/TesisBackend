'use strict';

const multer = require('multer');
const ApiError = require('../utils/apiError');

const MIME_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp'];
const TAMANO_MAXIMO_BYTES = 5 * 1024 * 1024; // 5 MB

const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANO_MAXIMO_BYTES },
  fileFilter: (req, file, cb) => {
    if (!MIME_PERMITIDOS.includes(file.mimetype)) {
      return cb(new ApiError(400, 'El adjunto debe ser una imagen JPG, PNG o WEBP.'));
    }
    cb(null, true);
  },
}).single('adjunto');

/**
 * Envuelve multer para traducir sus errores (tamaño excedido, tipo inválido)
 * a ApiError, que el manejador de errores central ya sabe convertir en la
 * respuesta JSON correspondiente. El nombre del campo del archivo es "adjunto".
 */
function subirAdjunto(req, res, next) {
  multerUpload(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const mensaje = err.code === 'LIMIT_FILE_SIZE'
        ? `El adjunto no puede superar los ${TAMANO_MAXIMO_BYTES / (1024 * 1024)}MB.`
        : 'El adjunto enviado no es válido.';
      return next(new ApiError(400, mensaje));
    }
    next(err); // ya es un ApiError (del fileFilter) u otro error real
  });
}

module.exports = { subirAdjunto };
