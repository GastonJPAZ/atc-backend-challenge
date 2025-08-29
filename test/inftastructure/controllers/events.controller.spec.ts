import { EventBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';

import { ClubUpdatedEvent } from '../../../src/domain/events/club-updated.event';
import { EventsController } from '../../../src/infrastructure/controllers/events.controller';

describe('EventsController', () => {
  let controller: EventsController;
  let eventBus: EventBus;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventsController],
      providers: [
        {
          provide: EventBus,
          useValue: { publish: jest.fn() },
        },
      ],
    }).compile();
    controller = module.get<EventsController>(EventsController);
    eventBus = module.get<EventBus>(EventBus);
  });

  it('should publish ClubUpdatedEvent', async () => {
    const body = { type: 'club_updated', clubId: 1, fields: ['attributes'] };
    await controller.receiveEvent(body as any);
    expect(eventBus.publish).toHaveBeenCalledWith(
      new ClubUpdatedEvent(1, ['attributes']),
    );
  });
});
