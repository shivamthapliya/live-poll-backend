import http from "http";
import { Server } from "socket.io";
import app from "./app.js";
import setupSocket from "./sockets/socket.handler.js";

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" }
});

setupSocket(io);

server.listen(3000, () => {
  console.log("Server running on port 3000");
});
