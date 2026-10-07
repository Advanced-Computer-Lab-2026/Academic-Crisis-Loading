import jwt from 'jsonwebtoken';

export function authorize(...roles) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ message: 'Authentication token is required' });
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      const message = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
      return res.status(401).json({ message });
    }

    const role = payload.role?.toLowerCase();

    if (!roles.includes(role)) {
      return res.status(403).json({ message: 'Only Coordinator or Administrator can access this' });
    }

    req.user = { id: payload.id, role };
    next();
  };
}