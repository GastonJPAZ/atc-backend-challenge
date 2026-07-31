import { Controller, Get, Query, Res, UsePipes } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { FastifyReply } from 'fastify';
import * as moment from 'moment';
import { createZodDto, ZodValidationPipe } from 'nestjs-zod';
import { z } from 'nestjs-zod/z';

import {
  ClubWithAvailability,
  GetAvailabilityQuery,
} from '../../domain/commands/get-availaiblity.query';
import { RequestContext } from '../context/request-context';

const GetAvailabilitySchema = z.object({
  placeId: z.string(),
  date: z
    .string()
    .regex(/\d{4}-\d{2}-\d{2}/)
    .refine((date) => moment(date).isValid())
    .transform((date) => moment(date).toDate()),
});

class GetAvailabilityDTO extends createZodDto(GetAvailabilitySchema) {}

@Controller('search')
export class SearchController {
  constructor(private queryBus: QueryBus, private context: RequestContext) {}

  @Get()
  @UsePipes(ZodValidationPipe)
  async searchAvailability(
    @Query() query: GetAvailabilityDTO,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ClubWithAvailability[]> {
    const { result, state } = await this.context.run<ClubWithAvailability[]>(
      'user',
      () =>
        this.queryBus.execute(
          new GetAvailabilityQuery(query.placeId, query.date),
        ),
    );

    // El cuerpo de la respuesta no cambia: la degradación se comunica por
    // headers, para que el consumidor pueda decidir qué hacer sin que se le
    // rompa el parseo.
    reply.header('X-Data-Freshness', state.stale ? 'stale' : 'fresh');
    reply.header('X-Data-Complete', state.partial ? 'false' : 'true');

    return result;
  }
}
