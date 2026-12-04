import {
  AllowNull,
  AutoIncrement,
  BelongsTo,
  Column,
  CreatedAt,
  ForeignKey,
  Model,
  PrimaryKey,
  Table,
  UpdatedAt
} from "sequelize-typescript";
import Queue from "./Queue";
import Company from "./Company";

@Table
class Prompt extends Model<Prompt> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @AllowNull(false)
  @Column
  name: string;

  @AllowNull(false)
  @Column
  prompt: string;

  @AllowNull(false)
  @Column
  apiKey: string;

  @Column({ defaultValue: 10 })
  maxMessages: number;

  @Column({ defaultValue: 100 })
  maxTokens: number;

  @Column({ defaultValue: 1 })
  temperature: number;

  @Column({ defaultValue: 0 })
  promptTokens: number;

  @Column({ defaultValue: 0 })
  completionTokens: number;

  @Column({ defaultValue: 0 })
  totalTokens: number;

  @Column
  model: string;

  @AllowNull(false)
  @Column
  voice: string;

  @AllowNull(true)
  @Column
  voiceKey:string;

  @AllowNull(true)
  @Column
  voiceRegion:string;

  @Column({ defaultValue: "openai" })
  provider: string;

  @AllowNull(true)
  @Column
  activationKeywords: string;

  @Column({ defaultValue: false })
  sendWelcomeMessage: boolean;

  @AllowNull(true)
  @Column
  welcomeMessage: string;

  @Column({ defaultValue: false })
  sendHandoffMessage: boolean;

  @AllowNull(true)
  @Column
  handoffMessage: string;

  @AllowNull(true)
  @Column
  knowledgeBase: string;

  @Column({ defaultValue: true })
  resetOnClose: boolean;

  @AllowNull(true)
  @Column
  finishKeywords: string;

  @AllowNull(true)
  @Column
  restartKeywords: string;

  @AllowNull(true)
  @Column
  restartMessage: string;

  @AllowNull(true)
  @Column
  inactivityMessage: string;

  @Column({ defaultValue: 0 })
  inactivityMinutes: number;

  @AllowNull(true)
  @Column
  promptUrl: string;

  @AllowNull(true)
  @Column
  knowledgeBaseUrl: string;

  @AllowNull(true)
  @Column
  lastSyncedAt: Date;

  @AllowNull
  @ForeignKey(() => Queue)
  @Column
  queueId: number;

  @BelongsTo(() => Queue)
  queue: Queue;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Prompt;
