import { Router } from "express";
import isAuth from "../middleware/isAuth";
import * as PushController from "../controllers/PushController";

const pushRoutes = Router();

pushRoutes.get("/push/public-key", isAuth, PushController.getPublicKey);
pushRoutes.post("/push/subscribe", isAuth, PushController.subscribe);
pushRoutes.post("/push/unsubscribe", isAuth, PushController.unsubscribe);
pushRoutes.post("/push/test", isAuth, PushController.sendTest);

export default pushRoutes;
