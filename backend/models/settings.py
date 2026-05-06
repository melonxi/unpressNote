from database import db

class Settings(db.Model):
    __tablename__ = 'settings'
    id = db.Column(db.Integer, primary_key=True)
    theme = db.Column(db.String(50), nullable=False)

    def to_dict(self):
        return {
            'id': self.id,
            'theme': self.theme
        }
