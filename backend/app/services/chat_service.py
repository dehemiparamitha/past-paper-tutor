import uuid
from datetime import datetime
from typing import Optional, List, Dict, Any
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import select, desc
from app.models.chat import ChatSession, ChatMessage
from app.schemas.chat import (
    ChatSessionResponse, ChatSessionCreate,
    ChatMessageResponse, ChatMessageCreate,
)
from app.services.rag_service import ask_question

class ChatService:
    def __init__(self, db: Session):
        self.db = db

    def list_sessions(
        self, user_id: Optional[uuid.UUID] = None, limit: int = 30, offset: int = 0
    ) -> List[ChatSessionResponse]:
        stmt = select(ChatSession)
        if user_id is not None:
            stmt = stmt.where(ChatSession.user_id == user_id)
        stmt = stmt.order_by(desc(ChatSession.updated_at), desc(ChatSession.id)).offset(offset).limit(limit)
        sessions = list(self.db.execute(stmt).scalars().all())
        return [ChatSessionResponse.model_validate(s) for s in sessions]

    def get_session(
        self, session_id: uuid.UUID, user_id: Optional[uuid.UUID] = None
    ) -> Optional[ChatSessionResponse]:
        stmt = select(ChatSession).where(ChatSession.id == session_id)
        if user_id is not None:
            stmt = stmt.where(ChatSession.user_id == user_id)
        session = self.db.execute(stmt).scalar_one_or_none()
        if not session:
            return None
        return ChatSessionResponse.model_validate(session)

    def create_session(
        self, session_in: ChatSessionCreate, user_id: Optional[uuid.UUID] = None
    ) -> ChatSessionResponse:
        session = ChatSession(
            title=session_in.title or "New Conversation",
            user_id=user_id,
        )
        self.db.add(session)
        self.db.commit()
        self.db.refresh(session)
        return ChatSessionResponse.model_validate(session)

    def delete_session(self, session_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        session = self.db.execute(
            select(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.user_id == user_id,
            )
        ).scalar_one_or_none()
        if not session:
            return False
        self.db.delete(session)
        self.db.commit()
        return True

    def ask_in_session(
        self,
        session_id: uuid.UUID,
        question: str,
        user_id: Optional[uuid.UUID] = None,
    ) -> Dict[str, Any]:
        # 1. Ensure session exists and belongs to the user
        session = self.db.execute(
            select(ChatSession).where(ChatSession.id == session_id)
        ).scalar_one_or_none()

        if not session:
            session = ChatSession(
                id=session_id,
                title=question[:40] + ("..." if len(question) > 40 else ""),
                user_id=user_id,
            )
            self.db.add(session)
            self.db.flush()
        else:
            if user_id is not None and session.user_id != user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Not authorized to access this chat session.",
                )
            if session.title in ("New Conversation", "New chat"):
                session.title = question[:40] + ("..." if len(question) > 40 else "")
            session.updated_at = datetime.utcnow()

        # 2. Record User Message
        user_msg = ChatMessage(
            session_id=session.id,
            sender="user",
            content=question,
        )
        self.db.add(user_msg)
        self.db.flush()

        # 3. Generate AI response via RAG pipeline
        rag_answer = ask_question(question)
        answer_text = rag_answer if isinstance(rag_answer, str) else str(rag_answer)

        # 4. Record Assistant Message
        bot_msg = ChatMessage(
            session_id=session.id,
            sender="assistant",
            content=answer_text,
            sources=[],
        )
        self.db.add(bot_msg)
        self.db.commit()
        self.db.refresh(bot_msg)

        return {
            "session_id": str(session.id),
            "user_message_id": str(user_msg.id),
            "assistant_message_id": str(bot_msg.id),
            "answer": bot_msg.content,
            "sources": bot_msg.sources or [],
            "title": session.title,
        }
