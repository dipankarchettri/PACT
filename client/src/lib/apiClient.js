import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: { 'X-Pact-Request': '1' },
    timeout: 30_000
});

export const adminAPI = {
    session: (signal) => apiClient.get('/admin/session', { signal }),
    login: (password) => apiClient.post('/admin/session', { password }),
    logout: () => apiClient.delete('/admin/session')
};

// Student API methods
export const studentAPI = {
    // Get all students with optional filters
    getAll: (params = {}) => {
        return apiClient.get('/students', { params });
    },

    // Get single student by ID
    getById: (id) => {
        return apiClient.get(`/students/${id}`);
    },

    // Create new student
    create: (studentData) => {
        return apiClient.post('/students', studentData);
    },

    // Update student
    update: (id, studentData, token) => {
        const headers = token ? { Authorization: 'Bearer ' + token } : undefined;
        return apiClient.put(`/students/${id}`, studentData, { headers });
    },

    requestCode: (id) => apiClient.post(`/students/${id}/send-otp`),
    verifyCode: (id, code) => apiClient.post(`/students/${id}/verify-otp`, { code }),
    uploadAvatar: (id, file, token) => {
        const data = new FormData();
        data.append('avatar', file);
        return apiClient.post(`/students/${id}/avatar`, data, {
            headers: { Authorization: 'Bearer ' + token }
        });
    },

    // Delete student
    delete: (id) => {
        return apiClient.delete(`/students/${id}`);
    },

    // Refresh student data
    refresh: (id) => {
        return apiClient.post(`/students/${id}/refresh`);
    },

    // Refresh all students data
    refreshAll: () => {
        return apiClient.post('/students/refresh-all');
    }
};

export default apiClient;
