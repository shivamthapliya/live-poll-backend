import express from "express";
import {
  getActivePoll,
  getPollResults,
  isPollActive
} from "../controllers/poll.controller.js";

const router = express.Router();

router.get("/active", getActivePoll);
router.get("/results", getPollResults);
router.get("/is-active", isPollActive);

export default router;
