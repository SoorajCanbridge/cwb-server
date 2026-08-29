const Joi = require("joi");
const { success } = require("./ApiResponse");
const catchAsync = require("./catchAsync");
const validate = require("../middleware/validate");
const { authenticate } = require("../middleware/authenticate");
const { requirePermission } = require("../middleware/requirePermission");
const express = require("express");

const objectId = Joi.string().hex().length(24);

function idParamSchema() {
  return Joi.object({ params: Joi.object({ id: objectId.required() }).required() });
}

function createController(service, labels) {
  return {
    list: async (req, res) => {
      const data = await service.list(req.query, req.user);
      return success(res, { message: labels.list, data });
    },
    get: async (req, res) => {
      const item = await service.getById(req.params.id);
      return success(res, { message: labels.get, data: { [labels.key]: item } });
    },
    create: async (req, res) => {
      const item = await service.create(req.body, req.user, req);
      return success(res, { message: labels.create, data: { [labels.key]: item }, status: 201 });
    },
    update: async (req, res) => {
      const item = await service.update(req.params.id, req.body, req.user, req);
      return success(res, { message: labels.update, data: { [labels.key]: item } });
    },
    remove: async (req, res) => {
      const item = await service.remove(req.params.id, req.user, req);
      return success(res, { message: labels.remove, data: item });
    },
  };
}

function crudRoutes({ permissions, controller, createSchema, updateSchema, extra }) {
  const router = express.Router();
  router.use(authenticate);
  router.get("/", requirePermission(permissions.view), catchAsync(controller.list));
  router.post("/", requirePermission(permissions.create), validate(createSchema), catchAsync(controller.create));
  if (typeof extra === "function") extra(router);
  router.get("/:id", requirePermission(permissions.view), validate(idParamSchema()), catchAsync(controller.get));
  if (controller.update && permissions.update) {
    router.patch("/:id", requirePermission(permissions.update), validate(updateSchema), catchAsync(controller.update));
  }
  if (controller.remove && permissions.delete) {
    router.delete("/:id", requirePermission(permissions.delete), validate(idParamSchema()), catchAsync(controller.remove));
  }
  return router;
}

module.exports = { objectId, idParamSchema, createController, crudRoutes };
