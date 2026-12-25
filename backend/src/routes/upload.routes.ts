import { Router, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import { authenticate, requireRole } from '../middlewares/auth.middleware'
import { storeUploadedImage } from '../services/upload.service'
import { AppError } from '../utils/AppError'
import { asyncHandler } from '../utils/asyncHandler'

const MAX_FILE_BYTES = 10 * 1024 * 1024

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: 10,
  },
})

function handleMulterUpload(
  middleware: (req: Request, res: Response, cb: (err?: unknown) => void) => void
) {
  return (req: Request, res: Response, next: NextFunction) => {
    middleware(req, res, (err?: unknown) => {
      if (!err) {
        next()
        return
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(
            new AppError(
              'Uploaded image exceeds maximum size of 10 MB',
              400,
              'IMAGE_TOO_LARGE'
            )
          )
          return
        }
        next(new AppError(err.message, 400, 'UPLOAD_ERROR'))
        return
      }
      next(err)
    })
  }
}

const router = Router()

router.post(
  '/image',
  authenticate,
  requireRole('BACKOFFICE'),
  handleMulterUpload(upload.single('file')),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) {
      throw new AppError('Image file is required (field name: file)', 400, 'MISSING_FILE')
    }
    const rawScope =
      typeof req.body?.scope === 'string'
        ? req.body.scope
        : typeof req.query.scope === 'string'
          ? req.query.scope
          : 'general'

    const saved = await storeUploadedImage(req.file, rawScope)
    res.status(201).json({ success: true, data: saved })
  })
)

router.post(
  '/images',
  authenticate,
  requireRole('BACKOFFICE'),
  handleMulterUpload(upload.array('files', 10)),
  asyncHandler(async (req: Request, res: Response) => {
    const files = Array.isArray(req.files) ? req.files : []
    if (files.length === 0) {
      throw new AppError(
        'At least one image file is required (field name: files)',
        400,
        'MISSING_FILES'
      )
    }
    const rawScope =
      typeof req.body?.scope === 'string'
        ? req.body.scope
        : typeof req.query.scope === 'string'
          ? req.query.scope
          : 'story'

    const results = await Promise.all(
      files.map((file) => storeUploadedImage(file, rawScope))
    )
    res.status(201).json({ success: true, data: results })
  })
)

export default router
