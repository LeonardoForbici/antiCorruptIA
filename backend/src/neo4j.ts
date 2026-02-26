import neo4j, { Driver, Session } from "neo4j-driver";
import dotenv from "dotenv";

dotenv.config();

const URI = process.env.NEO4J_URI || "bolt://localhost:7687";
const USER = process.env.NEO4J_USER || "neo4j";
const PASSWORD = process.env.NEO4J_PASSWORD || "anticorruptia123";

let driver: Driver;

export function getDriver(): Driver {
    if (!driver) {
        driver = neo4j.driver(URI, neo4j.auth.basic(USER, PASSWORD));
        console.log("[Neo4j] Driver initialized →", URI);
    }
    return driver;
}

export function getSession(): Session {
    return getDriver().session();
}

export async function verifyConnection(): Promise<boolean> {
    try {
        await getDriver().verifyConnectivity();
        console.log("[Neo4j] Connection verified ✓");
        return true;
    } catch (err) {
        console.warn("[Neo4j] Connection failed — running in offline mode.", (err as Error).message);
        return false;
    }
}

export async function closeDriver(): Promise<void> {
    if (driver) {
        await driver.close();
        console.log("[Neo4j] Driver closed.");
    }
}
