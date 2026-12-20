import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { MongoClient, Db } from 'mongodb';

export interface HistoryRecord {
  userId: string;
  sessionId?: string;
  datasourceId?: string;
  timestamp: Date;
  prompt: string;
  generatedSql?: string;
  modelUsed?: string;
  response?: string;
  tokensUsed?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  costUsd?: number;
  status: 'success' | 'error' | 'cannot_answer';
  errorDetail?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class MongoHistoryService implements OnApplicationBootstrap {
  private readonly logger = new Logger('MongoHistoryService');
  private client?: MongoClient;
  private db?: Db;
  private isConnected = false;

  async onApplicationBootstrap() {
    const mongoUrl = process.env.MONGODB_URL || 'mongodb://mongodb:27017/askme';
    try {
      this.client = new MongoClient(mongoUrl, { serverSelectionTimeoutMS: 3000 });
      await this.client.connect();
      this.db = this.client.db();

      // Ensure indexes on query_history collection
      await this.db.collection('query_history').createIndex({ userId: 1, sessionId: 1, timestamp: -1 });
      await this.db.collection('query_history').createIndex({ timestamp: -1 });
      this.isConnected = true;
      this.logger.log('Connected to MongoDB successfully and initialized query_history indexes.');
    } catch (error) {
      this.isConnected = false;
      this.logger.warn(`MongoDB connection failed: ${error instanceof Error ? error.message : 'unknown error'}. History logging will fall back gracefully.`);
    }
  }

  async saveHistory(record: HistoryRecord): Promise<void> {
    if (!this.isConnected || !this.db) {
      return;
    }
    try {
      await this.db.collection('query_history').insertOne({
        ...record,
        timestamp: record.timestamp || new Date()
      });
    } catch (error) {
      this.logger.error(`Failed to save history to MongoDB: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  async getHistory(userId: string, sessionId?: string, limit = 50): Promise<any[]> {
    if (!this.isConnected || !this.db) {
      return [];
    }
    try {
      const query: Record<string, any> = { userId };
      if (sessionId) {
        query.sessionId = sessionId;
      }
      return await this.db.collection('query_history')
        .find(query)
        .sort({ timestamp: -1 })
        .limit(limit)
        .toArray();
    } catch (error) {
      this.logger.error(`Failed to fetch history from MongoDB: ${error instanceof Error ? error.message : 'unknown error'}`);
      return [];
    }
  }
}
