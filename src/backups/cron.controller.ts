import { Controller, Get, Headers, UnauthorizedException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { BackupsService } from './backups.service';

/**
 * Copias diarias cuando la API corre como función (Vercel): no hay temporizador, así que Vercel Cron
 * llama aquí una vez al día con «Authorization: Bearer CRON_SECRET».
 */
@ApiExcludeController()
@Controller('cron')
export class CronController {
  constructor(private readonly backups: BackupsService) {}

  @Public()
  @Get('backups')
  async daily(@Headers('authorization') auth?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret || auth !== `Bearer ${secret}`) throw new UnauthorizedException();
    return { made: await this.backups.dailyRun() };
  }
}
