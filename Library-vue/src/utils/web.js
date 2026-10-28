import request from './request';
export const get = (url, params) => request.get('/api/' + url, { params });
export const post = (url, data) => request.post('/api/' + url, data);
export const put = (url, data) => request.put('/api/' + url, data);
export const remove = url => request.delete('/api/' + url);
export const times = ['08:00–10:00', '10:00–12:00', '12:00–14:00', '14:00–16:00', '16:00–18:00', '18:00–20:00', '20:00–22:00'];
