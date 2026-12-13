import { apiRequest } from '../../lib/api';
import type { Task, TaskInput, TaskUpdate } from './types';

export const taskApi = {
    list(): Promise<Task[]>
    {
        return apiRequest<Task[]>('/api/tasks');
    },

    create(input: TaskInput): Promise<Task>
    {
        return apiRequest<Task>('/api/tasks', {
            method: 'POST',
            body: JSON.stringify(input)
        });
    },

    update(id: string, input: TaskUpdate): Promise<Task>
    {
        return apiRequest<Task>(`/api/tasks/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(input)
        });
    },

    remove(id: string): Promise<void>
    {
        return apiRequest<void>(`/api/tasks/${id}`, {
            method: 'DELETE'
        });
    }
};
