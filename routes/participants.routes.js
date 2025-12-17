import express from "express";
import {
  getParticipants,
  checkDuplicateName
} from "../controllers/participants.controller.js";

const router = express.Router();

router.get("/", getParticipants);
router.get("/check-name", checkDuplicateName);

export default router;
