import { NotFoundException } from '@nestjs/common';
import { AttachmentController } from './attachment.controller';

describe('AttachmentController template access', () => {
  it('answers 404 for template uploads', async () => {
    const moduleRef = { get: jest.fn() };
    const templateRepo = { findById: jest.fn().mockResolvedValue(undefined) };
    const args = Array(16).fill({});
    args[11] = templateRepo;
    args[13] = moduleRef;
    const controller = new (AttachmentController as any)(...args);

    await expect(
      controller.findEditableTemplate(
        'template-id',
        { id: 'user-id' },
        { id: 'workspace-id' },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(moduleRef.get).not.toHaveBeenCalled();
  });
});
