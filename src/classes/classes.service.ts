import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Class } from './entities/class.entity';
import { ClassMember, MemberRole, MemberStatus } from './entities/class-member.entity';
import { CreateClassDto } from './dto/create-class.dto';
import { UserRecentActivity, ActivityEntityType } from '../users/entities/user-recent-activity.entity';

@Injectable()
export class ClassesService {
  constructor(
    @InjectRepository(Class) private classRepo: Repository<Class>,
    @InjectRepository(ClassMember) private classMemberRepo: Repository<ClassMember>,
    private dataSource: DataSource, 
  ) {}

  async create(dto: CreateClassDto, ownerId: number) {

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Create the Class entity
      const newClass = this.classRepo.create({
        name: dto.name,
        description: dto.description,
        banner_type: dto.banner_type,
        banner_url: dto.banner_url,
        purpose: dto.purpose,
        category: dto.category,
        subject: dto.subject,
        approval_required: dto.approval_required,
        owner_id: ownerId,
        allowed_email_domains: dto.allowed_email_domains,
        allowed_emails: dto.allowed_emails,
        restricted_email_domains: dto.restricted_email_domains,
        restricted_emails: dto.restricted_emails,
        date_created: new Date(dto.date_created),
      });

      const savedClass = await queryRunner.manager.save(newClass);

      // Add the Owner as the sole Admin/Active Member
      const ownerMember = new ClassMember();
      ownerMember.class_id = savedClass.id;
      ownerMember.user_id = ownerId;
      ownerMember.role = MemberRole.OWNER;
      ownerMember.status = MemberStatus.ACTIVE;

      await queryRunner.manager.save(ClassMember, ownerMember);

      // Log Recent Activity for the Owner
      const activity = new UserRecentActivity();
      activity.user_id = ownerId;
      activity.entity_type = ActivityEntityType.CLASS;
      activity.entity_id = savedClass.id;
      activity.last_interacted_at = new Date();

      await queryRunner.manager.save(UserRecentActivity, activity);

      // Commit
      await queryRunner.commitTransaction();
      return { message: 'Class created successfully', class_id: savedClass.id };

    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async requestToJoin(classId: number, userId: number) {
    // Check if user is already a member
    const existingMember = await this.classMemberRepo.findOne({
      where: { class_id: classId, user_id: userId },
    });

    if (existingMember) {
      return { message: 'User is already a member or has a pending request.' };
    }

    // Check 'approval_required'
    const classEntity = await this.classRepo.findOne({ where: { id: classId } });

    if (!classEntity) {
      throw new NotFoundException('Class not found');
    }

    // If approval is required -> WAITING, otherwise -> ACTIVE
    const initialStatus = classEntity.approval_required 
      ? MemberStatus.WAITING 
      : MemberStatus.ACTIVE;

    // Create the new member record
    const newMember = this.classMemberRepo.create({
      class_id: classId,
      user_id: userId,
      role: MemberRole.MEMBER,
      status: initialStatus,
    });

    await this.classMemberRepo.save(newMember);

    return { 
      message: initialStatus === MemberStatus.ACTIVE 
        ? 'Joined class successfully.' 
        : 'Request to join submitted. Waiting for approval.' 
    };
  }

  async getPendingRequests(classId: number) {
    const requests = await this.classMemberRepo.find({
      where: {
        class_id: classId,
        status: MemberStatus.WAITING,
      },
      relations: ['user', 'user.profile'], 
    });

    // Map to the requested JSON format
    return requests.map((member) => {
      const user = member.user;
      const profile = user.profile; 

      return {
        user_id: user.id.toString(),
        email: user.email,
        first_name: profile?.firstName || null,
        middle_name: profile?.middleName || null,
        last_name: profile?.lastName || null,
        roll_no: profile?.rollNo || null,
      };
    });
  }

  async decideRequest(classId: number, body: { user_id?: number; action: 'accept' | 'reject' | 'accept_all' }) {
    const { user_id, action } = body;

    // Handle "Accept All"
    if (action === 'accept_all') {
      await this.classMemberRepo.update(
        { class_id: classId, status: MemberStatus.WAITING },
        { status: MemberStatus.ACTIVE }
      );
      return { message: 'All pending requests accepted.' };
    }

    if (!user_id) {
      throw new BadRequestException('User ID is required for accept/reject actions.');
    }

    // Handle "Accept" (Single User)
    if (action === 'accept') {
      const result = await this.classMemberRepo.update(
        { class_id: classId, user_id: user_id, status: MemberStatus.WAITING },
        { status: MemberStatus.ACTIVE }
      );

      if (result.affected === 0) {
        throw new NotFoundException('Pending request not found for this user.');
      }
      return { message: 'Request accepted.' };
    }

    // Handle "Reject" (Single User)
    if (action === 'reject') {
      const result = await this.classMemberRepo.delete({
        class_id: classId,
        user_id: user_id,
        status: MemberStatus.WAITING,
      });

      if (result.affected === 0) {
        throw new NotFoundException('Pending request not found for this user.');
      }
      return { message: 'Request rejected.' };
    }

    throw new BadRequestException('Invalid action provided.');
  }
}