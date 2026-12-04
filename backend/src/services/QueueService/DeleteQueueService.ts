import ShowQueueService from "./ShowQueueService";
import Prompt from "../../models/Prompt";

const DeleteQueueService = async (
  queueId: number | string,
  companyId: number
): Promise<void> => {
  const queue = await ShowQueueService(queueId, companyId);

  await Prompt.update(
    { queueId: null },
    { where: { queueId: queue.id, companyId } }
  );

  await queue.destroy();
};

export default DeleteQueueService;
