import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { User } from "../models/user.model.js";
import { Todo } from "../models/todo.model.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import jwt from "jsonwebtoken";
import { otpStore } from "../utils/otpStore.js";
import sendEmail from "../utils/sendEmail.js";
import { cookieOptions } from "../constants.js";

const generateAccessAndRefreshToken = async (userId) => {
  try {
    const user = await User.findById(userId);
    const accessToken = user.generateAccessToken();
    const refreshToekn = user.generateRefreshToken();

    user.refreshToken = refreshToekn;
    await user.save({ validateBeforeSave: false });

    return { accessToken, refreshToekn };
  } catch (error) {
    throw new ApiError(500, "something went wrong while generating tokens");
  }
};

const registerUser = asyncHandler(async (req, res) => {
  const { fullName, email, username, password } = req.body;
  console.log("Received registration data:", {
    fullName,
    email,
    username,
    password,
  });

  if (
    [fullName, email, username, password].some((field) => field.trim() === "")
  ) {
    console.log("Validation failed: one or more fields are empty");
    throw new ApiError(400, "all fields are required!");
  }
  console.log("Validation passed: all fields provided");

  const existedUser = await User.findOne({ $or: [{ email }, { username }] });
  console.log("Checked for existing user:", existedUser);

  if (existedUser) {
    console.log("User with given email or username already exists");
    throw new ApiError(409, "user with email or username already exists");
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry
  otpStore.set(email, {
    otp,
    userData: {
      fullName,
      email,
      username,
      password,
    },
    otpExpiry,
  });
  console.log("OTP generated and stored:", { otp, otpExpiry });

  const message = `Your OTP for registration is ${otp}. It is valid for 10 minutes.`;
  await sendEmail({
    to: email,
    subject: "Registration OTP",
    html: `<p>${message}</p>`,
  });
  console.log("OTP email sent to:", email);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        {},
        "OTP sent to your email successfully. Please verify to complete registration."
      )
    );
});

const verifyRegistrationOtp = asyncHandler(async (req, res) => {
  const { email, otp } = req.body;
  console.log("Verifying OTP for email:", email, "with OTP:", otp);

  if (!email || !otp) {
    console.log("Email or OTP missing in request body");
    throw new ApiError(400, "Email and OTP are required");
  }

  const storedData = otpStore.get(email);
  console.log("Fetched OTP data from store:", storedData);

  if (!storedData) {
    console.log("No OTP data found or OTP expired");
    throw new ApiError(400, "Invalid or expired OTP");
  }

  if (storedData.otp !== otp) {
    console.log("Provided OTP does not match stored OTP");
    throw new ApiError(400, "Incorrect OTP");
  }

  if (new Date() > storedData.otpExpiry) {
    otpStore.delete(email);
    console.log("OTP expired and deleted from store");
    throw new ApiError(400, "OTP has expired");
  }

  const { userData } = storedData;
  console.log("Creating new user with data:", userData);
  const newUser = await User.create(userData);
  otpStore.delete(email);
  console.log("User created successfully and OTP data deleted from store");

  return res
    .status(201)
    .json(new ApiResponse(201, newUser, "User registered successfully"));
});

const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    throw new ApiError(400, "Email and password are required");
  }

  const user = await User.findOne({ email });
  if (!user || !(await user.isPasswordCorrect(password))) {
    throw new ApiError(401, "Invalid email or password");
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry
  otpStore.set(email, { otp, userId: user._id, otpExpiry });
  const message = `Your OTP for login is ${otp}. It is valid for 10 minutes.`;
  await sendEmail({
    to: email,
    subject: "Login OTP",
    html: `<p>${message}</p>`,
  });

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        {},
        "OTP sent to your email successfully. Please verify to complete login."
      )
    );
});

const verifyLoginOtp = asyncHandler(async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp) {
    throw new ApiError(400, "Email and OTP are required");
  }

  const storedData = otpStore.get(email);
  if (!storedData) {
    throw new ApiError(400, "Invalid or expired OTP");
  }

  if (storedData.otp !== otp) {
    throw new ApiError(400, "Incorrect OTP");
  }

  if (new Date() > storedData.otpExpiry) {
    otpStore.delete(email);
    throw new ApiError(400, "OTP has expired");
  }

  const { userId } = storedData;
  const { accessToken, refreshToekn } =
    await generateAccessAndRefreshToken(userId);
  otpStore.delete(email);

  console.log("AccessToekn", accessToken);
  console.log("RefreshToekn", refreshToekn);

  const loggedInUser = await User.findById(userId).select(
    "-password -refreshToken"
  );

  return res
    .status(200)
    .cookie("accessToken", accessToken, cookieOptions)
    .cookie("refreshToken", refreshToekn, cookieOptions)
    .json(
      new ApiResponse(
        200,
        {
          user: loggedInUser,
          accessToken,
          refreshToekn,
        },
        "User logged in successfully"
      )
    );
});

const logoutUser = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(
    req.user._id,
    {
      $unset: { refreshToken: 1 },
    },
    { new: true }
  );

  return res
    .status(200)
    .clearCookie("accessToken", cookieOptions)
    .clearCookie("refreshToken", cookieOptions)
    .json(new ApiResponse(200, {}, "User logged out successfully"));
});

const refreshAccessToken = asyncHandler(async (req, res) => {
  const incomingRefreshToken =
    req.cookies?.refreshToken || req.body?.refreshToken;
  if (!incomingRefreshToken) {
    throw new ApiError(401, "unauthorized, refresh token is required");
  }

  try {
    const decoded = jwt.verify(
      incomingRefreshToken,
      process.env.REFRESH_TOKEN_SECRET
    );
    const user = await User.findById(decoded._id);
    if (!user || user?.refreshToken !== incomingRefreshToken) {
      throw new ApiError(401, "unauthorized, invalid refresh token");
    }
    const { accessToken, refreshToekn: newRefreshToken } =
      await generateAccessAndRefreshToken(user._id);

    return res
      .status(200)
      .cookie("accessToken", accessToken, cookieOptions)
      .cookie("refreshToken", newRefreshToken, cookieOptions)
      .json(
        new ApiResponse(
          200,
          { accessToken, refreshToekn: newRefreshToken },
          "Access token refreshed successfully"
        )
      );
  } catch (error) {
    throw new ApiError(
      401,
      error?.message || "unauthorized, invalid refresh token"
    );
  }
});

const getUserProfile = asyncHandler(async (req, res) => {
  const userId = req.user?._id;
  const now = new Date();

  const result = await User.aggregate([
    { $match: { _id: userId } },
    {
      $project: {
        fullName: 1,
        username: 1,
        email: 1,
      },
    },
    {
      $lookup: {
        from: "todos",
        localField: "_id",
        foreignField: "user",
        as: "todos",
      },
    },
    {
      $addFields: {
        totalTodos: { $size: "$todos" },
        completedTodos: {
          $size: {
            $filter: {
              input: "$todos",
              as: "todo",
              cond: { $eq: ["$$todo.isCompleted", true] },
            },
          },
        },
        pendingTodos: {
          $size: {
            $filter: {
              input: "$todos",
              as: "todo",
              cond: {
                $and: [
                  { $eq: ["$$todo.isCompleted", false] },
                  {
                    $or: [
                      { $eq: ["$$todo.dueDate", null] },
                      { $gte: ["$$todo.dueDate", now] },
                    ],
                  },
                ],
              },
            },
          },
        },
        overdueTodos: {
          $size: {
            $filter: {
              input: "$todos",
              as: "todo",
              cond: {
                $and: [
                  { $eq: ["$$todo.isCompleted", false] },
                  { $lt: ["$$todo.dueDate", now] },
                ],
              },
            },
          },
        },
        priorityBreakdown: {
          low: {
            $size: {
              $filter: {
                input: "$todos",
                as: "todo",
                cond: { $eq: ["$$todo.priority", "low"] },
              },
            },
          },
          medium: {
            $size: {
              $filter: {
                input: "$todos",
                as: "todo",
                cond: { $eq: ["$$todo.priority", "medium"] },
              },
            },
          },
          high: {
            $size: {
              $filter: {
                input: "$todos",
                as: "todo",
                cond: { $eq: ["$$todo.priority", "high"] },
              },
            },
          },
        },
        closestDueDate: {
          $min: {
            $map: {
              input: {
                $filter: {
                  input: "$todos",
                  as: "todo",
                  cond: {
                    $and: [
                      { $eq: ["$$todo.isCompleted", false] },
                      { $ne: ["$$todo.dueDate", null] },
                    ],
                  },
                },
              },
              as: "todo",
              in: "$$todo.dueDate",
            },
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        fullName: 1,
        username: 1,
        email: 1,
        totalTodos: 1,
        completedTodos: 1,
        pendingTodos: 1,
        overdueTodos: 1,
        priorityBreakdown: 1,
      },
    },
  ]);

  if (!result || result.length === 0) {
    throw new ApiError(404, "User not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, result[0], "User profile fetched successfully"));
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    throw new ApiError(400, "Current and new passwords are required");
  }

  const user = await User.findById(req.user?._id);
  if (!user || !(await user.isPasswordCorrect(currentPassword))) {
    throw new ApiError(401, "Invalid current password");
  }

  user.password = newPassword;
  await user.save({ validateBeforeSave: false });

  const { accessToken, refreshToekn } = await generateAccessAndRefreshToken(
    user._id
  );

  const finalUser = await User.findById(user._id).select(
    "-password -refreshToken"
  );

  return res
    .status(200)
    .cookie("accessToken", accessToken, cookieOptions)
    .cookie("refreshToken", refreshToekn, cookieOptions)
    .json(
      new ApiResponse(
        200,
        { user: finalUser, accessToken, refreshToekn },
        "Password changed successfully"
      )
    );
});

const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) {
    throw new ApiError(400, "Email is required");
  }

  const user = await User.findOne({ email });
  if (!user) {
    throw new ApiError(404, "User with this email does not exist");
  }
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry
  otpStore.set(email, { otp, userId: user._id, otpExpiry });
  const message = `Your OTP for password reset is ${otp}. It is valid for 10 minutes.`;
  await sendEmail({
    to: email,
    subject: "Password Reset OTP",
    html: `<p>${message}</p>`,
  });
  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        {},
        "OTP sent to your email successfully. Please verify to reset your password."
      )
    );
});

const verifyForgotPasswordOtp = asyncHandler(async (req, res) => {
  const { email, otp, newPassword } = req.body;
  if (!email || !otp || !newPassword) {
    throw new ApiError(400, "Email, OTP and new password are required");
  }

  const storedData = otpStore.get(email);
  if (!storedData) {
    throw new ApiError(400, "Invalid or expired OTP");
  }

  if (storedData.otp !== otp) {
    throw new ApiError(400, "Incorrect OTP");
  }

  if (new Date() > storedData.otpExpiry) {
    otpStore.delete(email);
    throw new ApiError(400, "OTP has expired");
  }

  const user = await User.findById(storedData.userId);
  if (!user) {
    otpStore.delete(email);
    throw new ApiError(404, "User not found");
  }

  user.password = newPassword;
  await user.save({ validateBeforeSave: false });
  otpStore.delete(email);

  const { accessToken, refreshToekn } = await generateAccessAndRefreshToken(
    user._id
  );

  const finalUser = await User.findById(user._id).select(
    "-password -refreshToken"
  );

  return res
    .status(200)
    .cookie("accessToken", accessToken, cookieOptions)
    .cookie("refreshToken", refreshToekn, cookieOptions)
    .json(
      new ApiResponse(
        200,
        { user: finalUser, accessToken, refreshToekn },
        "Password reset successfully"
      )
    );
});

const updateUserProfile = asyncHandler(async (req, res) => {
  const { fullName, email, username } = req.body;
  if ([fullName, email, username].some((field) => field.trim() === "")) {
    throw new ApiError(400, "All fields are required");
  }

  // Check if email or username entered already exists for another user
  const existingUser = await User.findOne({
    $or: [{ email }, { username }],
    _id: { $ne: req.user?._id },
  });

  if (existingUser) {
    throw new ApiError(409, "User with this email or username already exists");
  }

  const user = await User.findByIdAndUpdate(
    req.user?._id,
    {
      $set: {
        fullName,
        email,
        username,
      },
    },
    { new: true }
  ).select("-password -refreshToken");

  return res
    .status(200)
    .json(new ApiResponse(200, user, "User profile updated successfully"));
});

export {
  registerUser,
  verifyRegistrationOtp,
  loginUser,
  verifyLoginOtp,
  logoutUser,
  refreshAccessToken,
  getUserProfile,
  changePassword,
  forgotPassword,
  verifyForgotPasswordOtp,
  updateUserProfile,
};
