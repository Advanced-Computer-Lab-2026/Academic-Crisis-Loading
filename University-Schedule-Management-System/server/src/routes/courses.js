import { Router } from 'express';
import multer from 'multer';
import { createCourse, getAllCourses, getCourse, updateCourse, importCourses, deleteCourse } from '../controllers/courseController.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
const router = Router();

router.get('/', getAllCourses);
router.post('/import', upload.single('file'), importCourses); // must come before '/:id'
router.get('/:id', getCourse);
router.post('/', createCourse);
router.patch('/:id', updateCourse);
router.delete('/:id', deleteCourse);
export default router;