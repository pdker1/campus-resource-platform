import axios from 'axios';
import { Message } from 'element-ui';

const service = axios.create({ baseURL: process.env.VUE_APP_API_BASE || '', timeout: 15000 });
service.interceptors.request.use(config => {
    const token = localStorage.getItem('token');
    if (token) config.headers.token = token;
    return config;
});
service.interceptors.response.use(response => {
    const data = response.data;
    if (data.code !== undefined && data.code !== 200) {
        const error = new Error(data.msg || '操作失败，请重试');
        error.code = data.code;
        if (data.code === 401 || data.code === 402) {
            localStorage.removeItem('token');
            if (!location.hash.startsWith('#/login')) location.hash = '/login';
        }
        Message.error(error.message);
        return Promise.reject(error);
    }
    return data;
}, error => {
    Message.error(error.response ? '请求失败，请稍后重试' : '无法连接服务，请检查后端是否已启动');
    return Promise.reject(error);
});
export default service;
