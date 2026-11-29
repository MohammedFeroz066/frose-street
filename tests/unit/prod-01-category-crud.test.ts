import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('PROD-01: Category CRUD Backend & UI Contracts', () => {
  it('defines PostgreSQL menu_categories migration with RLS & app_user grants', () => {
    const migPath = path.resolve(process.cwd(), 'server/src/db/migrations/023_menu_categories.ts');
    expect(fs.existsSync(migPath)).toBe(true);
    const src = fs.readFileSync(migPath, 'utf8');
    expect(src).toContain('menu_categories');
    expect(src).toContain('ENABLE ROW LEVEL SECURITY');
    expect(src).toContain('FORCE ROW LEVEL SECURITY');
    expect(src).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE menu_categories TO app_user');
  });

  it('exposes GET/POST/PUT/DELETE /categories routes in menu.routes.ts before /:id', () => {
    const routesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server/src/modules/menu/menu.routes.ts'),
      'utf8',
    );
    const getCatsIdx = routesSrc.indexOf("'/categories'");
    const putByIdIdx = routesSrc.indexOf("'/:id'");
    expect(getCatsIdx).toBeGreaterThan(-1);
    expect(putByIdIdx).toBeGreaterThan(getCatsIdx);
    expect(routesSrc).toMatch(/app\.post\(\s*'\/categories'/);
    expect(routesSrc).toMatch(/app\.put\(\s*'\/categories\/:id'/);
    expect(routesSrc).toMatch(/app\.delete\(\s*'\/categories\/:id'/);
  });

  it('provides Edit & Delete category modals in billing.html and handlers in billing.js & menu-panel.js', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'client/billing.html'), 'utf8');
    const billingJs = fs.readFileSync(path.resolve(process.cwd(), 'client/js/billing.js'), 'utf8');
    const menuPanelJs = fs.readFileSync(path.resolve(process.cwd(), 'client/js/menu-panel.js'), 'utf8');

    expect(html).toContain('id="modal-edit-category"');
    expect(html).toContain('id="modal-delete-category"');
    expect(billingJs).toContain('openEditCategoryModal');
    expect(billingJs).toContain('submitEditCategory');
    expect(billingJs).toContain('openDeleteCategoryModal');
    expect(billingJs).toContain('confirmDeleteCategory');
    expect(menuPanelJs).toContain('btn-edit-category');
    expect(menuPanelJs).toContain('btn-delete-category');
  });
});
