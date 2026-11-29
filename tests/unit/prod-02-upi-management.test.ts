import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('PROD-02: UPI ID Management Backend & UI Contracts', () => {
  it('defines 024_vendor_upi_ids migration and registers it in migrator', () => {
    const migPath = path.resolve(process.cwd(), 'server/src/db/migrations/024_vendor_upi_ids.ts');
    expect(fs.existsSync(migPath)).toBe(true);
    const migSrc = fs.readFileSync(migPath, 'utf8');
    expect(migSrc).toContain('upi_ids_json');
    const migratorSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/src/db/migrator.ts'), 'utf8');
    expect(migratorSrc).toContain('024_vendor_upi_ids');
  });

  it('exposes POST/PATCH/DELETE /upi-ids routes in auth.routes.ts', () => {
    const routesSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/src/modules/auth/auth.routes.ts'), 'utf8');
    expect(routesSrc).toContain("app.post('/upi-ids'");
    expect(routesSrc).toContain("app.patch('/upi-ids/:id'");
    expect(routesSrc).toContain("app.delete('/upi-ids/:id'");
  });

  it('renders UPI selector, remove button, and inline error in settings-component.js', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'client/js/settings-component.js'), 'utf8');
    expect(src).toContain('sett-upi-select');
    expect(src).toContain('btn-remove-upi-id');
    expect(src).toContain('sett-upi-error');
    expect(src).toContain('/api/v1/auth/upi-ids');
  });
});
