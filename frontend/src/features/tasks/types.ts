export interface Task
{
    id: string;
    title: string;
    description: string | null;
    completed: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface TaskInput
{
    title: string;
    description?: string;
}

export interface TaskUpdate
{
    title?: string;
    description?: string | null;
    completed?: boolean;
}
