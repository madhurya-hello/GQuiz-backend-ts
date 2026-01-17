// src/announcements/entities/announcement-submission.entity.ts
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';
import { Announcement } from './announcement.entity';
import { User } from '../../users/entities/user.entity';

@Entity()
@Index(['announcement_id', 'user_id'], { unique: true })
export class AnnouncementSubmission {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'json' })
  uploads: any[];

  @Column({ type: 'int', nullable: true })
  marks_secured: number | null;

  @Column({ type: 'int', nullable: true })
  total_marks: number | null;

  @Column({ type: 'text', nullable: true })
  ai_remark: string | null;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  // --- RELATIONSHIPS ---

  @Column()
  announcement_id: number;

  @ManyToOne(() => Announcement, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'announcement_id' })
  announcement: Announcement;

  @Column()
  user_id: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;
}