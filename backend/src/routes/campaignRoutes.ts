import express from "express";
import fs from "fs";
import path from "path";
import isAuth from "../middleware/isAuth";

import * as CampaignController from "../controllers/CampaignController";
import multer from "multer";
import uploadConfig from "../config/upload";

const upload = multer(uploadConfig);
const memoryUpload = multer({ storage: multer.memoryStorage() });
const campaignResourcesUpload = multer({
  storage: multer.diskStorage({
    destination: (req: any, file, cb) => {
      const companyId = req.user?.companyId;
      const folder = path.resolve(__dirname, "..", "..", "public", `company${companyId}`, "campaigns");
      if (!fs.existsSync(folder)) {
        fs.mkdirSync(folder, { recursive: true });
      }
      cb(null, folder);
    },
    filename: (req, file, cb) => {
      const safeOriginal = file.originalname.replace(/\//g, "-").replace(/\s+/g, "_");
      cb(null, `${Date.now()}_${safeOriginal}`);
    }
  })
});

const routes = express.Router();

routes.get("/campaigns/list", isAuth, CampaignController.findList);
routes.get("/campaigns/resources/list", isAuth, CampaignController.listResources);
routes.delete("/campaigns/resources/:filename", isAuth, CampaignController.deleteResource);
routes.post(
  "/campaigns/inspect-excel",
  isAuth,
  memoryUpload.single("file"),
  CampaignController.inspectExcel
);
routes.post(
  "/campaigns/import-contacts",
  isAuth,
  memoryUpload.single("file"),
  CampaignController.importContacts
);

routes.get("/campaigns", isAuth, CampaignController.index);

routes.get("/campaigns/:id", isAuth, CampaignController.show);

routes.post("/campaigns", isAuth, CampaignController.store);

routes.put("/campaigns/:id", isAuth, CampaignController.update);

routes.delete("/campaigns/:id", isAuth, CampaignController.remove);

routes.post("/campaigns/:id/cancel", isAuth, CampaignController.cancel);

routes.post("/campaigns/:id/restart", isAuth, CampaignController.restart);

routes.post(
  "/campaigns/:id/media-upload",
  isAuth,
  upload.array("file"),
  CampaignController.mediaUpload
);

routes.post(
  "/campaigns/:id/media-files",
  isAuth,
  campaignResourcesUpload.array("files"),
  CampaignController.uploadMediaFiles
);

routes.delete(
  "/campaigns/:id/media-upload",
  isAuth,
  CampaignController.deleteMedia
);

export default routes;
