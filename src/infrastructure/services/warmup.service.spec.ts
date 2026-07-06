import { ConfigService } from '@nestjs/config';

import { AlquilaTuCanchaClient } from '../../domain/ports/aquila-tu-cancha.client';
import { WarmupService } from './warmup.service';

describe('WarmupService', () => {
  // ConfigService falso: devuelve el valor por defecto de cada clave.
  const config = { get: (_key: string, def: unknown) => def } as ConfigService;

  it('barre zonas -> clubs -> canchas -> slots (7 días por cancha)', async () => {
    const client = {
      getZones: jest.fn().mockResolvedValue([{ placeid: 'p1' }]),
      getClubs: jest.fn().mockResolvedValue([{ id: 10 }]),
      getCourts: jest.fn().mockResolvedValue([{ id: 100 }]),
      getAvailableSlots: jest.fn().mockResolvedValue([]),
    } as unknown as AlquilaTuCanchaClient;

    await new WarmupService(client, config).sweep();

    expect(client.getZones).toHaveBeenCalledTimes(1);
    expect(client.getClubs).toHaveBeenCalledWith('p1');
    expect(client.getCourts).toHaveBeenCalledWith(10);
    // 1 cancha x 7 días = 7 consultas de slots.
    expect(client.getAvailableSlots).toHaveBeenCalledTimes(7);
  });

  it('un fallo en una llamada no aborta el resto del barrido', async () => {
    const client = {
      getZones: jest
        .fn()
        .mockResolvedValue([{ placeid: 'p1' }, { placeid: 'p2' }]),
      getClubs: jest
        .fn()
        .mockRejectedValueOnce(new Error('mock caído')) // falla en p1
        .mockResolvedValueOnce([{ id: 10 }]), // p2 responde ok
      getCourts: jest.fn().mockResolvedValue([{ id: 100 }]),
      getAvailableSlots: jest.fn().mockResolvedValue([]),
    } as unknown as AlquilaTuCanchaClient;

    await new WarmupService(client, config).sweep();

    // Se intentó con ambas zonas y se continuó con p2 pese al fallo de p1.
    expect(client.getClubs).toHaveBeenCalledTimes(2);
    expect(client.getCourts).toHaveBeenCalledWith(10);
    expect(client.getAvailableSlots).toHaveBeenCalledTimes(7);
  });

  it('si falla getZones no explota y no consulta clubs', async () => {
    const client = {
      getZones: jest.fn().mockRejectedValue(new Error('mock caído')),
      getClubs: jest.fn(),
      getCourts: jest.fn(),
      getAvailableSlots: jest.fn(),
    } as unknown as AlquilaTuCanchaClient;

    await new WarmupService(client, config).sweep();

    expect(client.getClubs).not.toHaveBeenCalled();
  });
});
