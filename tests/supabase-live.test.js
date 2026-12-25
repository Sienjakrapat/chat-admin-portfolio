const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = 'https://kgrwhremamrfpruxcxdl.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_Tu8WqdGS4TAQS-zVhNzHJw_7_zlvfE5';
const BUCKET = 'portfolio-media';

const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

test('Supabase RLS allows public read, blocks anon write, and allows admin CRUD + Storage upload', async () => {
  const anonClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false }
  });

  // 1. Public read works
  const profRead = await anonClient.from('portfolio_profile').select('*').eq('id', 1).maybeSingle();
  assert.equal(profRead.error, null);
  assert.ok(profRead.data && profRead.data.display_name);

  // 2. Anon write is blocked by RLS on both DB and Storage
  const anonInsert = await anonClient.from('experiences').insert({
    workplace_name: 'Unauthorized Test',
    description: 'Should be rejected'
  });
  assert.ok(anonInsert.error, 'Expected RLS to block unauthenticated insert');

  const anonUpload = await anonClient.storage
    .from(BUCKET)
    .upload(`images/unauth-${Date.now()}.png`, ONE_BY_ONE_PNG, { contentType: 'image/png' });
  assert.ok(anonUpload.error, 'Expected Storage RLS to block unauthenticated upload');

  // 3. Optional authenticated admin check when TEST_ADMIN_PASSWORD is supplied
  if (!process.env.TEST_ADMIN_PASSWORD) {
    return;
  }

  const adminClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false }
  });
  const loginRes = await adminClient.auth.signInWithPassword({
    email: 'darkmanbaba@gmail.com',
    password: process.env.TEST_ADMIN_PASSWORD
  });
  assert.equal(loginRes.error, null);
  assert.equal(loginRes.data.user.app_metadata.is_admin, true);

  // 4. Admin uploads file to Storage and creates + deletes experience
  const objPath = `images/test-check-${Date.now()}.png`;
  const upRes = await adminClient.storage.from(BUCKET).upload(objPath, ONE_BY_ONE_PNG, {
    contentType: 'image/png',
    upsert: false
  });
  assert.equal(upRes.error, null);
  const { publicUrl } = adminClient.storage.from(BUCKET).getPublicUrl(objPath).data;

  const publicFetch = await fetch(publicUrl);
  assert.equal(publicFetch.status, 200);

  const insertRes = await adminClient
    .from('experiences')
    .insert({
      workplace_name: 'ทดสอบระบบเชื่อมต่อ Supabase',
      role_title: 'Chat Admin',
      period: '2026',
      description: 'ทดสอบเพิ่มและลบข้อมูลอัตโนมัติ',
      platforms: ['LINE OA', 'Shopee'],
      images: [publicUrl],
      videos: ['https://youtu.be/dQw4w9WgXcQ']
    })
    .select('*')
    .single();
  assert.equal(insertRes.error, null);
  assert.equal(insertRes.data.workplace_name, 'ทดสอบระบบเชื่อมต่อ Supabase');

  // Cleanup test row and storage object
  const delRow = await adminClient.from('experiences').delete().eq('id', insertRes.data.id);
  assert.equal(delRow.error, null);

  const delObj = await adminClient.storage.from(BUCKET).remove([objPath]);
  assert.equal(delObj.error, null);

  await adminClient.auth.signOut();
});
