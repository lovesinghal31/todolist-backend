import { Router } from "express";
import {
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
} from "../controllers/user.controller.js";
import {verifyJWT} from "../middlewares/auth.middleware.js";
const router = Router();

router.route("/register").post(registerUser);
router.route("/verify-registration-otp").post(verifyRegistrationOtp);
router.route("/login").post(loginUser);
router.route("/verify-login-otp").post(verifyLoginOtp);
router.route("/forgot-password").post(forgotPassword);

// secure routes
router.route("/logout").post(verifyJWT, logoutUser);
router.route("/refresh-access-token").post(verifyJWT, refreshAccessToken);
router.route("/profile").get(verifyJWT, getUserProfile);
router.route("/change-password").post(verifyJWT, changePassword);
router.route("/verify-forgot-password-otp").post(verifyForgotPasswordOtp);
router.route("/update-profile").patch(verifyJWT, updateUserProfile);

export default router;