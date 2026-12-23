from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Company, Contact, Deal, Task, User
from app.security import current_user
from app.services.notifications import create_notification_if_new

router = APIRouter(prefix="/api", tags=["tasks"])


class TaskInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    due_at: datetime
    status: Literal["open", "done"] = "open"
    assignee_id: UUID | None = None
    company_id: UUID | None = None
    contact_id: UUID | None = None
    deal_id: UUID | None = None


class TaskRead(TaskInput):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    created_by_id: UUID
    completed_at: datetime | None
    source: str


def active(db: Session, model, record_id: UUID):
    record = db.get(model, record_id)
    if record is None or getattr(record, "archived_at", None) is not None:
        raise HTTPException(422, "Related record is unavailable")
    if isinstance(record, User) and not record.is_active:
        raise HTTPException(422, "User is inactive")
    return record


@router.get("/tasks", response_model=list[TaskRead])
def list_tasks(
    company_id: UUID | None = None,
    contact_id: UUID | None = None,
    deal_id: UUID | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[Task]:
    """List tasks for the signed-in rep, or all tasks for a sales lead."""
    query = select(Task).order_by(Task.due_at)
    if user.role != "lead":
        query = query.where(Task.assignee_id == user.id)
    if company_id is not None:
        query = query.where(Task.company_id == company_id)
    if contact_id is not None:
        query = query.where(Task.contact_id == contact_id)
    if deal_id is not None:
        query = query.where(Task.deal_id == deal_id)
    return list(db.scalars(query))


def save_task(payload: TaskInput, db: Session, user: User, task: Task | None = None) -> Task:
    if not payload.title.strip():
        raise HTTPException(422, "Task title cannot be blank")
    if payload.due_at.tzinfo is None:
        raise HTTPException(422, "Due time must include a timezone")
    assignee = payload.assignee_id or (task.assignee_id if task else user.id)
    if user.role != "lead" and assignee != user.id:
        raise HTTPException(403, "Only leads can assign tasks to others")
    active(db, User, assignee)
    for model, value in (
        (Company, payload.company_id),
        (Contact, payload.contact_id),
        (Deal, payload.deal_id),
    ):
        if value:
            active(db, model, value)
    values = payload.model_dump()
    values.update(assignee_id=assignee, title=payload.title.strip())
    values["completed_at"] = (
        (task.completed_at if task and task.completed_at else datetime.now(UTC))
        if payload.status == "done"
        else None
    )
    previous_assignee = task.assignee_id if task else None
    if task is None:
        task = Task(
            **values,
            created_by_id=user.id,
            source="lead-assigned" if assignee != user.id else "manual",
        )
        db.add(task)
        db.flush()
    else:
        for key, value in values.items():
            setattr(task, key, value)
    if assignee != user.id and assignee != previous_assignee:
        due_label = task.due_at.strftime("%b %d, %Y %H:%M UTC")
        create_notification_if_new(
            db,
            user_id=assignee,
            kind="task_assigned",
            title=f"New task assigned: {task.title}",
            body=f"{user.name} assigned you a task due {due_label}.",
            link_url="/tasks",
            company_id=task.company_id,
            contact_id=task.contact_id,
            deal_id=task.deal_id,
            task_id=task.id,
        )
    db.commit()
    db.refresh(task)
    return task


@router.post("/tasks", response_model=TaskRead, status_code=201)
def create_task(
    payload: TaskInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Task:
    return save_task(payload, db, user)


@router.put("/tasks/{task_id}", response_model=TaskRead)
def edit_task(
    task_id: UUID,
    payload: TaskInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Task:
    task = active(db, Task, task_id)
    if user.role != "lead" and task.assignee_id != user.id:
        raise HTTPException(403, "You cannot edit this task")
    return save_task(payload, db, user, task)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Response:
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(404, "Task not found")
    if user.role != "lead" and task.assignee_id != user.id:
        raise HTTPException(403, "You cannot delete this task")
    db.delete(task)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
