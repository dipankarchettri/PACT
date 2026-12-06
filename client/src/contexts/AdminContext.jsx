import { createContext, useContext, useState, useEffect } from 'react';
import { adminAPI } from '../lib/apiClient';
import { useToast } from './ToastContext';

const AdminContext = createContext(null);

export const AdminProvider = ({ children }) => {
    const [isAdmin, setIsAdmin] = useState(null);
    const { addToast } = useToast();

    useEffect(() => {
        const controller = new AbortController();
        adminAPI.session(controller.signal)
            .then(({ data }) => setIsAdmin(data.authenticated))
            .catch(() => {
                if (!controller.signal.aborted) setIsAdmin(false);
            });
        return () => controller.abort();
    }, []);

    const login = async (password) => {
        try {
            await adminAPI.login(password);
            setIsAdmin(true);
            addToast('Welcome back, Admin', 'success');
        } catch (error) {
            addToast(error.response?.data?.error || 'Could not sign in', 'error');
        }
    };

    const logout = async () => {
        try {
            await adminAPI.logout();
            setIsAdmin(false);
            addToast('Logged out successfully', 'info');
        } catch {
            addToast('Could not sign out. Try again.', 'error');
        }
    };

    return (
        <AdminContext.Provider value={{ isAdmin, login, logout }}>
            {children}
        </AdminContext.Provider>
    );
};

export const useAdmin = () => {
    const context = useContext(AdminContext);
    if (!context) throw new Error('useAdmin must be used within an AdminProvider');
    return context;
};
