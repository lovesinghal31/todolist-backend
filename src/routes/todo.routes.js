import { Router } from "express";
import {
  createTodo,
  getAllTodos,
  getTodoById,
  getTodoStats,
  updateTodo,
  toggleTodoCompletion,
  deleteTodo,
} from "../controllers/todo.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";
const router = Router();

// secure routes
router.route("/create-todo").post(verifyJWT, createTodo);
router.route("/todos").get(verifyJWT, getAllTodos);
router.route("/get-todo/:id").get(verifyJWT, getTodoById);
router.route("/stats").get(verifyJWT, getTodoStats);
router.route("/update-todo/:id").patch(verifyJWT, updateTodo);
router.route("/toggle-todo-completion/:id").patch(verifyJWT, toggleTodoCompletion);
router.route("/delete-todo/:id").delete(verifyJWT, deleteTodo);

export default router;