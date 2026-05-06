from database import db, get_db_session
from datetime import datetime, timezone
from .tag import Tag, document_tag  # 导入 document_tag



class Document(db.Model):
    __tablename__ = 'documents'

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(100), nullable=False, index=True, unique=True)
    content = db.Column(db.String(10000), nullable=True)  # 修改为可为空
    parent_id = db.Column(db.Integer, db.ForeignKey('documents.id'), index=True)
    level = db.Column(db.Integer, nullable=False, default=0)
    path = db.Column(db.String(255), nullable=False, default='', index=True)
    order = db.Column(db.Integer, nullable=False, default=0)
    version = db.Column(db.Integer, nullable=False, default=1)
    created_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc)
    )
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc)
    )
    is_deleted = db.Column(db.Boolean, nullable=False, default=False, index=True)
    is_pinned = db.Column(db.Boolean, nullable=False, default=False, index=True)
    is_archived = db.Column(db.Boolean, nullable=False, default=False, index=True)
    
    tags = db.relationship("Tag", secondary=document_tag, back_populates="documents")
    children = db.relationship(
        "Document",
        backref=db.backref("parent", remote_side=[id]),
        lazy='selectin',
        cascade="all, delete-orphan"
    )

    def to_dict(self):
        return {
            'id': self.id,
            'title': self.title,
            'content': self.content,
            'parent_id': self.parent_id,
            'level': self.level,
            'path': self.path,
            'order': self.order,
            'created_at': self.created_at,
            'updated_at': self.updated_at,
            'is_deleted': self.is_deleted,
            'tags': [tag.to_dict() for tag in self.tags] if self.tags else [],
            'version': self.version,
            'is_pinned': self.is_pinned,
            'is_archived': self.is_archived,
            'children': [child.to_dict() for child in self.children]
        }

    def add_tag(self, tag_name):
        db_session = get_db_session()
        tag = db_session.query(Tag).filter_by(name=tag_name).first()
        if not tag:
            tag = Tag(name=tag_name)
            db_session.add(tag)
        if tag not in self.tags:
            self.tags.append(tag)
            db_session.commit()
            Tag.update_usage_count(tag.id)

    def remove_tag(self, tag_name):
        db_session = get_db_session()
        tag = db_session.query(Tag).filter_by(name=tag_name).first()
        if tag and tag in self.tags:
            self.tags.remove(tag)
            db_session.commit()
            Tag.update_usage_count(tag.id)

    def update_tags(self, new_tags):
        current_tags = set(tag.name for tag in self.tags)
        new_tags_set = set(new_tags)

        # 移除不再需要的标签
        for tag_name in current_tags - new_tags_set:
            self.remove_tag(tag_name)

        # 添加新的标签
        for tag_name in new_tags_set - current_tags:
            self.add_tag(tag_name)
