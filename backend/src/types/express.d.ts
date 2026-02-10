import 'express';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        roles?: string[];
        email?: string;
        permissions?: string[];
      };
      authorizedProductIds?: string[];
    }
  }
}
