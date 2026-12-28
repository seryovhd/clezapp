import api from "../../services/api";
import {
    getCachedQuickMessages,
    setCachedQuickMessages,
    invalidateQuickMessagesCache,
    isQuickMessagesSessionSynced
} from "../../helpers/quickMessagesCache";

const useQuickMessages = () => {

    const save = async (data) => {
        const { data: responseData } = await api.request({
            url: '/quick-messages',
            method: 'POST',
            data
        });
        invalidateQuickMessagesCache();
        return responseData;
    }

    const update = async (data) => {
        const { data: responseData } = await api.request({
            url: `/quick-messages/${data.id}`,
            method: 'PUT',
            data
        });
        invalidateQuickMessagesCache();
        return responseData;
    }

    const deleteRecord = async (id) => {
        const { data } = await api.request({
            url: `/quick-messages/${id}`,
            method: 'DELETE'
        });
        invalidateQuickMessagesCache();
        return data;
    }

    const list = async (params) => {
        const { data } = await api.request({
            url: '/quick-messages/list',
            method: 'GET',
            params
        });
        return data;
    }

    const listCached = async ({ companyId, userId, force = false } = {}) => {
        if (!force && isQuickMessagesSessionSynced(companyId, userId)) {
            const cached = getCachedQuickMessages(companyId, userId);
            if (cached) return cached;
        }
        const data = await list({ companyId, userId });
        return setCachedQuickMessages(companyId, userId, Array.isArray(data) ? data : []);
    }

    return {
        save,
        update,
        deleteRecord,
        list,
        listCached
    }
}

export default useQuickMessages;