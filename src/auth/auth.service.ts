import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';

/** Cuentas de las dueños para el panel web y para enlazar sus negocios con la nube. */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.prisma.account.findUnique({ where: { email } })) throw new ConflictException('Ya existe una cuenta con ese correo');
    const account = await this.prisma.account.create({
      data: { email, name: dto.name.trim(), passwordHash: await bcrypt.hash(dto.password, 12) },
    });
    return this.session(account);
  }

  async login(dto: LoginDto) {
    const account = await this.prisma.account.findUnique({ where: { email: dto.email.trim().toLowerCase() } });
    if (!account || !account.isActive || !(await bcrypt.compare(dto.password, account.passwordHash))) {
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }
    return this.session(account);
  }

  async me(accountId: string) {
    const a = await this.prisma.account.findUnique({ where: { id: accountId } });
    if (!a) throw new UnauthorizedException();
    return { id: a.id, email: a.email, name: a.name };
  }

  private session(a: { id: string; email: string; name: string }) {
    return {
      accessToken: this.jwt.sign({ sub: a.id, email: a.email }),
      account: { id: a.id, email: a.email, name: a.name },
    };
  }
}
