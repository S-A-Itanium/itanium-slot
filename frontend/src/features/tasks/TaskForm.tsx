import { useState, type FormEvent } from 'react';

import type { Task, TaskInput } from './types';

interface TaskFormProps
{
    initialTask?: Task | null;
    onSubmit: (input: TaskInput) => Promise<void>;
    onCancel?: () => void;
}

export default function TaskForm({ initialTask, onSubmit, onCancel }: TaskFormProps)
{
    const [title, setTitle] = useState(initialTask?.title ?? '');
    const [description, setDescription] = useState(initialTask?.description ?? '');
    const [submitting, setSubmitting] = useState(false);

    const isEditing = initialTask !== null && initialTask !== undefined;

    async function handleSubmit(event: FormEvent<HTMLFormElement>)
    {
        event.preventDefault();

        const cleanTitle = title.trim();

        if (!cleanTitle)
        {
            return;
        }

        setSubmitting(true);

        try
        {
            await onSubmit({
                title: cleanTitle,
                description: description.trim()
            });

            if (!isEditing)
            {
                setTitle('');
                setDescription('');
            }
        }
        catch
        {
            // The parent component displays the API error and keeps the form values.
        }
        finally
        {
            setSubmitting(false);
        }
    }

    return (
        <form className="task-form" onSubmit={handleSubmit}>
            <div className="form-heading">
                <div>
                    <p className="eyebrow">{isEditing ? 'EDIT TASK' : 'NEW ITEM'}</p>
                    <h2>{isEditing ? 'Update your task' : 'Add a task'}</h2>
                </div>
                {isEditing && onCancel && (
                    <button className="button button-quiet" type="button" onClick={onCancel}>
                        Cancel
                    </button>
                )}
            </div>

            <label className="field-label" htmlFor="task-title">Title</label>
            <input
                id="task-title"
                className="text-input"
                value={title}
                onChange={event => setTitle(event.target.value)}
                placeholder="What needs to get done?"
                maxLength={200}
                required
            />

            <label className="field-label" htmlFor="task-description">Description <span>Optional</span></label>
            <textarea
                id="task-description"
                className="text-input text-area"
                value={description}
                onChange={event => setDescription(event.target.value)}
                placeholder="Add a little context..."
                maxLength={2000}
                rows={3}
            />

            <button className="button button-primary submit-button" type="submit" disabled={submitting || !title.trim()}>
                {submitting ? 'Saving...' : isEditing ? 'Save changes' : 'Create task'}
            </button>
        </form>
    );
}
