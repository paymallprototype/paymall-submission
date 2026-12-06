import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEdgeFunctionUrl,
  callEdgeFunction,
  canAccessAdminPanel,
  getRoleBadgeLabel,
  hasOwnerOrStaffRole,
  isOwnerOrStaffRole,
  MeResponse,
  resolvePostLoginRoute,
} from './edgeApi';

test('buildEdgeFunctionUrl normalizes trailing and leading slashes', () => {
  assert.equal(
    buildEdgeFunctionUrl('https://abc.supabase.co/', '/me'),
    'https://abc.supabase.co/functions/v1/me'
  );
  assert.equal(
    buildEdgeFunctionUrl('http://127.0.0.1:54321', 'store-admin/team'),
    'http://127.0.0.1:54321/functions/v1/store-admin/team'
  );
});

test('resolvePostLoginRoute routes admins and store staff to admin, customers to home', () => {
  const adminMe: MeResponse = { home: 'platform-admin', is_platform_admin: true };
  assert.equal(resolvePostLoginRoute(adminMe), 'admin');

  const ownerMe: MeResponse = {
    home: 'store-admin',
    is_platform_admin: false,
    business: {
      role: 'owner',
      store: { id: 's1', name: 'Fresh Mart', status: 'active' },
    },
  };
  assert.equal(resolvePostLoginRoute(ownerMe), 'admin');

  const staffMe: MeResponse = {
    home: 'store-admin',
    business: {
      role: 'staff',
      store: { id: 's1', name: 'Fresh Mart', status: 'active' },
    },
  };
  assert.equal(resolvePostLoginRoute(staffMe), 'admin');

  const customerMe: MeResponse = {
    home: 'customer',
    is_platform_admin: false,
    business: null,
    customer: { id: 'c1', name: 'Rahul' },
  };
  assert.equal(resolvePostLoginRoute(customerMe), 'home');
  assert.equal(resolvePostLoginRoute(null), 'home');
});

test('getRoleBadgeLabel formats verified role labels accurately', () => {
  assert.equal(getRoleBadgeLabel(null), 'Guest');
  assert.equal(getRoleBadgeLabel({ home: 'admin', is_platform_admin: true }), 'Platform Admin');
  assert.equal(
    getRoleBadgeLabel({
      home: 'store-admin',
      business: { role: 'owner', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    'Store Owner'
  );
  assert.equal(
    getRoleBadgeLabel({
      home: 'store-admin',
      business: { role: 'staff', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    'Store Staff'
  );
  assert.equal(
    getRoleBadgeLabel({ home: 'customer', customer: { id: 'c1' } }),
    'Customer'
  );
});

test('callEdgeFunction returns safe structured error without throwing when unconfigured', async () => {
  const res = await callEdgeFunction('shop/checkout', { method: 'POST', body: {} });
  assert.equal(res.ok, false);
  assert.equal(res.status, 0);
  assert.equal(typeof res.error, 'string');
});

test('isOwnerOrStaffRole and hasOwnerOrStaffRole only allow owner and staff roles', () => {
  assert.equal(isOwnerOrStaffRole('owner'), true);
  assert.equal(isOwnerOrStaffRole('OWNER'), true);
  assert.equal(isOwnerOrStaffRole('staff'), true);
  assert.equal(isOwnerOrStaffRole(' Staff '), true);
  assert.equal(isOwnerOrStaffRole('customer'), false);
  assert.equal(isOwnerOrStaffRole(''), false);
  assert.equal(isOwnerOrStaffRole(null), false);
  assert.equal(isOwnerOrStaffRole(undefined), false);

  assert.equal(
    hasOwnerOrStaffRole({
      home: 'store-admin',
      business: { role: 'owner', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    true
  );
  assert.equal(
    hasOwnerOrStaffRole({
      home: 'store-admin',
      business: { role: 'staff', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    true
  );
  assert.equal(
    hasOwnerOrStaffRole({
      home: 'customer',
      business: { role: 'customer', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    false
  );
  assert.equal(
    hasOwnerOrStaffRole({ home: 'customer', business: null, customer: { id: 'c1' } }),
    false
  );
});

test('canAccessAdminPanel denies customers and guests while allowing owner, staff, and platform admins', () => {
  assert.equal(canAccessAdminPanel(null), false);
  assert.equal(canAccessAdminPanel(undefined), false);
  assert.equal(
    canAccessAdminPanel({
      home: 'customer',
      is_platform_admin: false,
      business: null,
      customer: { id: 'c1', name: 'Customer' },
    }),
    false
  );
  assert.equal(
    canAccessAdminPanel({
      home: 'admin',
      is_platform_admin: false,
      business: { role: 'customer', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    false
  );
  assert.equal(
    canAccessAdminPanel({
      home: 'store-admin',
      is_platform_admin: false,
      business: null,
    }),
    false
  );
  assert.equal(
    canAccessAdminPanel({
      home: 'store-admin',
      is_platform_admin: false,
      business: { role: 'owner', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    true
  );
  assert.equal(
    canAccessAdminPanel({
      home: 'store-admin',
      is_platform_admin: false,
      business: { role: 'staff', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    true
  );
  assert.equal(
    canAccessAdminPanel({
      home: 'platform-admin',
      is_platform_admin: true,
    }),
    true
  );
  assert.equal(
    resolvePostLoginRoute({
      home: 'admin',
      is_platform_admin: false,
      business: { role: 'customer', store: { id: 's1', name: 'Fresh Mart', status: 'active' } },
    }),
    'home'
  );
});
