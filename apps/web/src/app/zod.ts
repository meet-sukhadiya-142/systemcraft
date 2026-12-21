import { z } from 'zod';

// The CSP has no 'unsafe-eval'. Zod's JIT probe (`new Function`) would raise a securitypolicyviolation report even
// though Zod catches the error, so the app runs Zod jitless. main.tsx imports this module first, before any schema in
// @systemcraft/domain is constructed.
z.config({ jitless: true });
