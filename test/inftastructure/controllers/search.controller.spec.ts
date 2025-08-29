import { QueryBus } from '@nestjs/cqrs';
import { Test, TestingModule } from '@nestjs/testing';

import { SearchController } from '../../../src/infrastructure/controllers/search.controller';

describe('SearchController', () => {
  let controller: SearchController;
  let queryBus: QueryBus;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [SearchController],
      providers: [
        {
          provide: QueryBus,
          useValue: { execute: jest.fn() },
        },
      ],
    }).compile();
    controller = module.get<SearchController>(SearchController);
    queryBus = module.get<QueryBus>(QueryBus);
  });

  it('should call QueryBus with correct params', async () => {
    const query = { placeId: 'testPlace', date: new Date('2022-08-20') };
    (queryBus.execute as jest.Mock).mockResolvedValue([]);
    const result = await controller.searchAvailability(query as any);
    expect(queryBus.execute).toHaveBeenCalled();
    expect(result).toEqual([]);
  });
});
