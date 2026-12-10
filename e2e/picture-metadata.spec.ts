import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openApp, openFile } from './helpers';

// IMG-005..IMG-009: a picture cropped, a region hidden, its metadata listed, changed and kept.

const photo = (): Buffer => readFileSync('tests/fixtures/images/photo.jpg');

async function saveDownload(page: Page): Promise<{ name: string; data: Buffer }> {
  const download = page.waitForEvent('download');
  await page.locator('.header-actions').getByRole('button', { name: 'Save', exact: true }).click();
  const d = await download;
  const chunks: Buffer[] = [];
  for await (const c of await d.createReadStream()) chunks.push(c as Buffer);
  return { name: d.suggestedFilename(), data: Buffer.concat(chunks) };
}

test('crops a picture file and keeps its description, not its position (IMG-005, IMG-009)', async ({ page }) => {
  const errors = await openApp(page);
  await openFile(page, 'photo.jpg', photo(), 'image/jpeg');
  const img = page.locator('.picture-view img');
  // Shown upright: the camera turned it a quarter turn (orientation 6).
  const natural = () => img.evaluate((el: HTMLImageElement) => (el.complete ? [el.naturalWidth, el.naturalHeight] : [0, 0]));
  await expect.poll(natural).toEqual([16, 32]);

  await page.getByRole('button', { name: 'Crop and retouch' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit the picture' });
  await expect(dialog.getByLabel('✂ Crop')).toBeChecked();
  const box = (await dialog.getByRole('img', { name: 'Picture being edited' }).boundingBox())!;
  await page.mouse.move(box.x + 0.3, box.y + 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 4);
  await page.mouse.move(box.x + box.width + 5, box.y + box.height / 2);
  await page.mouse.up();
  await expect(dialog.getByRole('status')).toHaveText('16 × 16 px');
  await dialog.getByRole('button', { name: 'Apply' }).click();

  // Asked before the new picture replaces the old one.
  const ask = page.getByRole('dialog', { name: 'Metadata of the picture' });
  await expect(ask).toContainText('Author — Ada Example');
  await expect(ask).toContainText('never kept');
  await ask.getByRole('button', { name: 'Keep the description' }).click();
  await expect.poll(natural).toEqual([16, 16]);

  const file = await saveDownload(page);
  expect(file.name).toBe('photo.jpg');
  expect(file.data[0]).toBe(0xff);
  const text = file.data.toString('latin1');
  expect(text).toContain('Ada Example');
  expect(text).not.toContain('Pentax');
  // No GPS directory, no thumbnail: a single start of scan.
  expect(text.split('\xff\xda').length).toBe(2);
  expect(errors).toEqual([]);
});

test('lists the metadata of a picture, changes, adds and removes them (IMG-007, IMG-008)', async ({ page }) => {
  const errors = await openApp(page);
  await openFile(page, 'photo.jpg', photo(), 'image/jpeg');
  await page.getByRole('button', { name: 'Properties and metadata…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Picture properties' });
  const exif = dialog.getByRole('region', { name: 'EXIF (camera)' });
  await expect(exif.getByRole('textbox', { name: 'Camera make' })).toHaveValue('Pentax');
  await expect(exif).toContainText('Turned 90° clockwise');
  const gps = dialog.getByRole('region', { name: 'GPS position' });
  await expect(gps.getByRole('textbox', { name: 'Position (latitude, longitude)' })).toHaveValue('48.8567, 2.3508');
  await expect(dialog.getByRole('region', { name: 'Thumbnail' })).toContainText('JPEG, 655 B');
  await expect(dialog.getByRole('region', { name: 'IPTC' }).getByRole('textbox', { name: 'City' })).toHaveValue('Orléans');
  await expect(dialog.getByRole('region', { name: 'XMP' }).getByRole('textbox', { name: 'Keywords' })).toHaveValue('red; blue');

  // A value that does not fit is refused.
  await exif.getByRole('textbox', { name: 'ExposureTime' }).fill('fast');
  await exif.getByRole('textbox', { name: 'ExposureTime' }).press('Tab');
  await expect(dialog.getByRole('alert')).toHaveText('This value does not fit the field.');
  // Changed, added, removed.
  await exif.getByRole('textbox', { name: 'Author' }).fill('Grace Example');
  await exif.getByRole('textbox', { name: 'Author' }).press('Tab');
  await expect(dialog.getByRole('alert')).toBeHidden();
  const xmp = dialog.getByRole('region', { name: 'XMP' });
  await xmp.getByRole('combobox', { name: 'Field to add to XMP' }).selectOption({ label: 'Description (dc:description)' });
  await xmp.getByRole('textbox', { name: 'Value of the new field of XMP' }).fill('Deux bandes');
  await xmp.getByRole('button', { name: 'Add' }).click();
  await expect(xmp.getByRole('textbox', { name: 'Description' })).toHaveValue('Deux bandes');
  await gps.getByRole('button', { name: 'Remove the group' }).click();
  await expect(dialog.getByRole('region', { name: 'GPS position' }).getByRole('textbox', { name: 'Position (latitude, longitude)' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Properties and metadata…' }).click();
  await expect(dialog.getByRole('region', { name: 'EXIF (camera)' }).getByRole('textbox', { name: 'Author' })).toHaveValue('Grace Example');
  await expect(dialog.getByRole('region', { name: 'GPS position' }).getByRole('textbox', { name: 'Position (latitude, longitude)' })).toHaveCount(0);
  // All removed but the orientation.
  await dialog.getByRole('button', { name: 'Remove all metadata' }).click();
  await expect(dialog.locator('table').getByRole('textbox')).toHaveCount(1);
  await expect(dialog.getByRole('textbox', { name: 'Orientation' })).toHaveValue('6');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  const file = await saveDownload(page);
  expect(file.data.toString('latin1')).not.toMatch(/Grace Example|Deux bandes|Orl/);
  expect(errors).toEqual([]);
});

test('hides a region of a picture of a document under an opaque rectangle (IMG-006, IMG-007)', async ({ page }) => {
  const errors = await openApp(page);
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 300;
    c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 300, 200);
    g.fillStyle = '#e11d48';
    g.font = '40px sans-serif';
    g.fillText('SECRET', 20, 80);
    return c.toDataURL('image/png');
  });
  await openFile(page, 'pic.md', `![White](${png})\n`);
  const img = page.getByRole('textbox', { name: 'Document' }).getByRole('img', { name: 'White' });
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Edit the picture…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit the picture' });
  // The blur says it is not meant for a text.
  await dialog.getByLabel('▒ Blur').check();
  await expect(dialog.getByRole('note')).toContainText('a blurred text may still be read');
  await dialog.getByLabel('■ Hide').check();
  const box = (await dialog.getByRole('img', { name: 'Picture being edited' }).boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 60);
  await page.mouse.move(box.x + 200, box.y + 95);
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  const pixel = (x: number, y: number) =>
    img.evaluate((el: HTMLImageElement, [px, py]) => {
      const c = document.createElement('canvas');
      c.width = el.naturalWidth;
      c.height = el.naturalHeight;
      const g = c.getContext('2d')!;
      g.drawImage(el, 0, 0);
      return Array.from(g.getImageData(px!, py!, 1, 1).data.slice(0, 3));
    }, [x, y]);
  // Every pixel of the word is black now.
  await expect.poll(() => pixel(60, 65)).toEqual([0, 0, 0]);
  expect(await pixel(150, 70)).toEqual([0, 0, 0]);
  expect(await pixel(250, 180)).toEqual([255, 255, 255]);

  // Its properties: a picture made here holds none; a title given.
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Properties and metadata…' }).click();
  const props = page.getByRole('dialog', { name: 'Picture properties' });
  await expect(props).toContainText('This picture holds no metadata.');
  const texts = props.getByRole('region', { name: 'PNG texts' });
  await texts.getByRole('combobox', { name: 'Field to add to PNG texts' }).fill('Title');
  await texts.getByRole('textbox', { name: 'Value of the new field of PNG texts' }).fill('Hidden');
  await texts.getByRole('button', { name: 'Add' }).click();
  await props.getByRole('button', { name: 'Apply' }).click();
  await img.click({ button: 'right' });
  await page.getByRole('menu').getByRole('menuitem', { name: 'Properties and metadata…' }).click();
  await expect(props.getByRole('region', { name: 'PNG texts' }).getByRole('textbox', { name: 'Title' })).toHaveValue('Hidden');
  await props.getByRole('button', { name: 'Cancel' }).click();
  expect(errors).toEqual([]);
});
