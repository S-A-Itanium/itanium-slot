import { useCallback, useEffect, useState } from 'react';

import TaskForm from './TaskForm';
import { taskApi } from './taskApi';
import type { Task, TaskInput } from './types';
import './TaskPage.css';

function getErrorMessage(error: unknown): string
{
    return error instanceof Error ? error.message : 'An unexpected error occurred.';
}

export default function TaskPage()
{
    const [tasks, setTasks] = useState<Task[]>([]);
    const [editingTask, setEditingTask] = useState<Task | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

    const loadTasks = useCallback(async () =>
    {
        setError(null);

        try
        {
            const result = await taskApi.list();
            setTasks(result);
        }
        catch (requestError)
        {
            setError(getErrorMessage(requestError));
        }
        finally
        {
            setLoading(false);
        }
    }, []);

    useEffect(() =>
    {
        void loadTasks();
    }, [loadTasks]);

    async function saveTask(input: TaskInput)
    {
        setError(null);

        try
        {
            if (editingTask)
            {
                const updated = await taskApi.update(editingTask.id, input);
                setTasks(current => current.map(task => task.id === updated.id ? updated : task));
                setEditingTask(null);
            }
            else
            {
                const created = await taskApi.create(input);
                setTasks(current => [created, ...current]);
            }
        }
        catch (requestError)
        {
            setError(getErrorMessage(requestError));
            throw requestError;
        }
    }

    async function toggleTask(task: Task)
    {
        setBusyTaskId(task.id);
        setError(null);

        try
        {
            const updated = await taskApi.update(task.id, {
                completed: !task.completed
            });

            setTasks(current => current.map(item => item.id === updated.id ? updated : item));
        }
        catch (requestError)
        {
            setError(getErrorMessage(requestError));
        }
        finally
        {
            setBusyTaskId(null);
        }
    }

    async function deleteTask(task: Task)
    {
        const confirmed = window.confirm(`Delete "${task.title}"?`);

        if (!confirmed)
        {
            return;
        }

        setBusyTaskId(task.id);
        setError(null);

        try
        {
            await taskApi.remove(task.id);
            setTasks(current => current.filter(item => item.id !== task.id));

            if (editingTask?.id === task.id)
            {
                setEditingTask(null);
            }
        }
        catch (requestError)
        {
            setError(getErrorMessage(requestError));
        }
        finally
        {
            setBusyTaskId(null);
        }
    }

    const completedCount = tasks.filter(task => task.completed).length;
    const pendingCount = tasks.length - completedCount;

    return (
        <main className="page-shell">
            <header className="topbar">
                <a className="brand" href="/" aria-label="Taskboard home">
                    <span className="brand-mark">✓</span>
                    <span>taskboard<span className="brand-period">.</span></span>
                </a>
                <span className="connection-status"><span className="status-dot" /> Local API</span>
            </header>

            <section className="hero">
                <p className="eyebrow">YOUR WORKSPACE</p>
                <h1>Make room for<br /><span>what matters.</span></h1>
                <p className="hero-copy">A simple place to capture tasks, keep moving, and see your progress.</p>
            </section>

            <section className="dashboard" aria-label="Task dashboard">
                <div className="summary-card">
                    <span className="summary-label">TOTAL TASKS</span>
                    <strong>{tasks.length}</strong>
                </div>
                <div className="summary-card">
                    <span className="summary-label">TO DO</span>
                    <strong>{pendingCount}</strong>
                </div>
                <div className="summary-card">
                    <span className="summary-label">COMPLETED</span>
                    <strong>{completedCount}</strong>
                </div>
            </section>

            {error && (
                <div className="error-banner" role="alert">
                    <span>{error}</span>
                    <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">×</button>
                </div>
            )}

            <div className="content-grid">
                <section className="panel form-panel">
                    <TaskForm
                        key={editingTask?.id ?? 'new-task'}
                        initialTask={editingTask}
                        onSubmit={saveTask}
                        onCancel={() => setEditingTask(null)}
                    />
                </section>

                <section className="task-section">
                    <div className="section-heading">
                        <div>
                            <p className="eyebrow">THE LIST</p>
                            <h2>Your tasks</h2>
                        </div>
                        <span className="task-count">{tasks.length} {tasks.length === 1 ? 'ITEM' : 'ITEMS'}</span>
                    </div>

                    {loading ? (
                        <div className="empty-state">Loading your tasks...</div>
                    ) : tasks.length === 0 ? (
                        <div className="empty-state">
                            <span className="empty-icon">✳</span>
                            <h3>Nothing on the list yet</h3>
                            <p>Add your first task to get started.</p>
                        </div>
                    ) : (
                        <div className="task-list">
                            {tasks.map(task => (
                                <article className={`task-card${task.completed ? ' is-completed' : ''}`} key={task.id}>
                                    <button
                                        className={`complete-toggle${task.completed ? ' checked' : ''}`}
                                        type="button"
                                        onClick={() => void toggleTask(task)}
                                        disabled={busyTaskId === task.id}
                                        aria-label={task.completed ? 'Mark as pending' : 'Mark as completed'}
                                    >
                                        {task.completed ? '✓' : ''}
                                    </button>

                                    <div className="task-content">
                                        <h3>{task.title}</h3>
                                        {task.description && <p>{task.description}</p>}
                                        <span className="task-state">{task.completed ? 'COMPLETED' : 'IN PROGRESS'}</span>
                                    </div>

                                    <div className="task-actions">
                                        <button
                                            type="button"
                                            className="icon-button"
                                            onClick={() => setEditingTask(task)}
                                            disabled={busyTaskId === task.id}
                                            aria-label={`Edit ${task.title}`}
                                            title="Edit task"
                                        >
                                            ✎
                                        </button>
                                        <button
                                            type="button"
                                            className="icon-button delete-button"
                                            onClick={() => void deleteTask(task)}
                                            disabled={busyTaskId === task.id}
                                            aria-label={`Delete ${task.title}`}
                                            title="Delete task"
                                        >
                                            ×
                                        </button>
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            <footer className="page-footer">
                <span>React · Fastify · PostgreSQL</span>
                <span>Built locally, ready for the cloud later.</span>
            </footer>
        </main>
    );
}
