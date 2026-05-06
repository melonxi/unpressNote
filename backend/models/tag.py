from database import db, get_db_session
from datetime import datetime, timezone
from sqlalchemy.orm import relationship
from sqlalchemy import func

# 定义关联表
document_tag = db.Table('document_tag',
    db.Column('document_id', db.Integer, db.ForeignKey('documents.id'), primary_key=True),
    db.Column('tag_id', db.Integer, db.ForeignKey('tags.id'), primary_key=True)
)

class Tag(db.Model):
    __tablename__ = 'tags'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(50), nullable=False, unique=True, index=True)
    description = db.Column(db.String(200), nullable=True)
    color = db.Column(db.String(7), nullable=True)  # 存储 HEX 颜色代码
    parent_id = db.Column(db.Integer, db.ForeignKey('tags.id'), nullable=True)
    usage_count = db.Column(db.Integer, default=0, nullable=False)
    is_deleted = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    last_usage_update = db.Column(db.DateTime, nullable=True)

    documents = relationship('Document', secondary=document_tag, back_populates='tags')
    parent = relationship('Tag', remote_side=[id], backref=db.backref('children', lazy='dynamic'))

    def to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'description': self.description,
            'color': self.color,
            'parent_id': self.parent_id,
            'usage_count': self.usage_count,
            'is_deleted': self.is_deleted,
            'created_at': self.created_at,
            'updated_at': self.updated_at,
            'last_usage_update': self.last_usage_update
        }

    @classmethod
    def update_usage_count(cls, tag_id):
        db_session = get_db_session()
        tag = db_session.query(cls).filter(cls.id == tag_id).first()
        if tag:
            tag.usage_count = db_session.query(func.count(document_tag.c.document_id)).filter(document_tag.c.tag_id == tag_id).scalar()
            tag.last_usage_update = datetime.now(timezone.utc)
            db_session.commit()

    @classmethod
    def get_tag_statistics(cls):
        return cls.query.filter(cls.is_deleted == False).all()

    @classmethod
    def update_all_usage_counts(cls):
        tags = cls.query.all()
        for tag in tags:
            cls.update_usage_count(tag.id)

    @classmethod
    def increment_usage(cls, tag_id):
        tag = cls.query.get(tag_id)
        if tag:
            tag.usage_count += 1
            tag.last_usage_update = datetime.now(timezone.utc)
            db.session.commit()

    @classmethod
    def decrement_usage(cls, tag_id):
        tag = cls.query.get(tag_id)
        if tag and tag.usage_count > 0:
            tag.usage_count -= 1
            tag.last_usage_update = datetime.now(timezone.utc)
            db.session.commit()
