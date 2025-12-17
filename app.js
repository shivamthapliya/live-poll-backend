import express from "express";
import cors from "cors";

import pollRoutes from "./routes/poll.routes.js";
import participantRoutes from "./routes/participants.routes.js";

const app = express();

app.use(cors());
app.use(express.json());

app.use("/poll", pollRoutes);
app.use("/participants", participantRoutes);

export default app;
