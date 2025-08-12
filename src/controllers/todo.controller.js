import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { Todo } from "../models/todo.model.js";
import { ApiResponse } from "../utils/ApiResponse.js";

const createTodo = asyncHandler(async (req, res) => {
  const { title, description, dueDate, priority } = req.body;
  if ([title, description, dueDate, priority].some((field) => field === "")) {
    throw new ApiError(400, "All fields are required");
  }

  const todo = await Todo.create({
    title,
    description,
    dueDate,
    priority,
    user: req.user._id,
  });

  return res
    .status(201)
    .json(new ApiResponse(200, todo, "Todo created successfully"));
});

const getAllTodos = asyncHandler(async (req, res) => {
  const now = new Date();

  const todos = await Todo.aggregate([
    { $match: { user: req.user?._id } },
    {
      $facet: {
        pending: [
          {
            $match: {
              isCompleted: false,
              $or: [{ dueDate: { $gte: now } }, { dueDate: null }],
            },
          },
          {
            $project: {
              user: 0,
              __v: 0,
              createdAt: 0,
              updatedAt: 0,
            },
          },
          { $sort: { dueDate: 1 } },
        ],
        completed: [
          { $match: { isCompleted: true } },
          {
            $project: {
              user: 0,
              __v: 0,
              createdAt: 0,
              updatedAt: 0,
            },
          },
          { $sort: { dueDate: 1 } },
        ],
        overdue: [
          {
            $match: {
              isCompleted: false,
              dueDate: { $lt: now },
            },
          },
          {
            $project: {
              user: 0,
              __v: 0,
              createdAt: 0,
              updatedAt: 0,
            },
          },
          { $sort: { dueDate: 1 } },
        ],
      },
    },
  ]);

  if (!todos || todos.length === 0) {
    throw new ApiError(404, "No todos found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, todos, "Todos fetched successfully"));
});

const getTodoById = asyncHandler(async (req, res) => {
  const todo = await Todo.findById(req.params?.id).populate(
    "user",
    "name email"
  );
  if (!todo) {
    throw new ApiError(404, "Todo not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, todo, "Todo fetched successfully"));
});

const getTodoStats = asyncHandler(async (req, res) => {
  const now = new Date();

  const stats = await Todo.aggregate([
    { $match: { user: req.user?._id } },

    {
      $group: {
        _id: null,
        totalTodos: { $sum: 1 },
        completedTodos: { $sum: { $cond: ["$isCompleted", 1, 0] } },
        pendingTodos: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$isCompleted", false] },
                  {
                    $or: [
                      { $gte: ["$dueDate", now] },
                      { $eq: ["$dueDate", null] },
                    ],
                  },
                ],
              },
              1,
              0,
            ],
          },
        },
        overdueTodos: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $lt: ["$dueDate", now] },
                  { $eq: ["$isCompleted", false] },
                ],
              },
              1,
              0,
            ],
          },
        },
        priorityLow: { $sum: { $cond: [{ $eq: ["$priority", "low"] }, 1, 0] } },
        priorityMedium: {
          $sum: { $cond: [{ $eq: ["$priority", "medium"] }, 1, 0] },
        },
        priorityHigh: {
          $sum: { $cond: [{ $eq: ["$priority", "high"] }, 1, 0] },
        },
        // Find closest due date among incomplete tasks only
        closestDueDate: {
          $min: {
            $cond: [
              {
                $and: [
                  { $eq: ["$isCompleted", false] },
                  { $ne: ["$dueDate", null] },
                ],
              },
              "$dueDate",
              null,
            ],
          },
        },
      },
    },

    {
      $lookup: {
        from: "todos",
        let: { userId: req.user?._id, closestDueDate: "$closestDueDate" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$user", "$$userId"] },
                  { $eq: ["$isCompleted", false] },
                  { $eq: ["$dueDate", "$$closestDueDate"] }, // still works if we filter above
                ],
              },
            },
          },
          { $sort: { dueDate: 1 } },
          { $limit: 1 },
        ],
        as: "nextUpcomingTask",
      },
    },

    {
      $unwind: { path: "$nextUpcomingTask", preserveNullAndEmptyArrays: true },
    },

    {
      $project: {
        _id: 0,
        totalTodos: 1,
        completedTodos: 1,
        pendingTodos: 1,
        overdueTodos: 1,
        priorityBreakdown: {
          low: "$priorityLow",
          medium: "$priorityMedium",
          high: "$priorityHigh",
        },
        nextUpcomingTask: 1,
      },
    },
  ]);

  if (!stats || stats.length === 0) {
    throw new ApiError(404, "No todos found for statistics");
  }

  return res
    .status(200)
    .json(
      new ApiResponse(200, stats[0], "Todo statistics fetched successfully")
    );
});

const updateTodo = asyncHandler(async (req, res) => {
  const { title, description, dueDate, priority, isCompleted } = req.body;
  if ([title, description, dueDate, priority].some((field) => field === "")) {
    throw new ApiError(400, "All fields are required");
  }

  const todo = await Todo.findByIdAndUpdate(
    req.params?.id,
    {
      title,
      description,
      dueDate,
      priority,
      isCompleted,
    },
    { new: true }
  );

  if (!todo) {
    throw new ApiError(404, "Todo not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, todo, "Todo updated successfully"));
});

const toggleTodoCompletion = asyncHandler(async (req, res) => {
  const todo = await Todo.findById(req.params?.id);
  if (!todo) {
    throw new ApiError(404, "Todo not found");
  }
  todo.isCompleted = !todo.isCompleted;
  await todo.save({ validateBeforeSave: false });
  return res
    .status(200)
    .json(new ApiResponse(200, todo, "Todo completion toggled successfully"));
});

const deleteTodo = asyncHandler(async (req, res) => {
  const todo = await Todo.findByIdAndDelete(req.params?.id);
  if (!todo) {
    throw new ApiError(404, "Todo not found");
  }
  return res
    .status(200)
    .json(new ApiResponse(200, {}, "Todo deleted successfully"));
});

export {
  createTodo,
  getAllTodos,
  getTodoById,
  getTodoStats,
  updateTodo,
  toggleTodoCompletion,
  deleteTodo,
};
