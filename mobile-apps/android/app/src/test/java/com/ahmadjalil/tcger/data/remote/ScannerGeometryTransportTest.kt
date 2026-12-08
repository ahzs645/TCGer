package com.ahmadjalil.tcger.data.remote

import com.ahmadjalil.tcger.data.scanner.ScannerServerGeometry
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test

class ScannerGeometryTransportTest {
    @Test fun unavailableServiceIsProbedWithoutUploadingAnImage() = runBlocking {
        val methods = mutableListOf<String>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            methods += chain.request().method
            assertEquals("Bearer test-token", chain.request().header("Authorization"))
            assertNull(chain.request().body)
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"available":false,"pipeline":"${ScannerServerGeometry.PIPELINE}","reason":"starting"}""".toResponseBody("application/json".toMediaType())).build()
        }.build()
        try {
            assertNull(ScannerGeometryTransport.fetch(RemoteServiceFactory(client).create("https://contract.test"),
                "Bearer test-token", byteArrayOf(1, 2, 3), 100, 200))
            assertEquals(listOf("GET"), methods)
        } finally { client.dispatcher.executorService.shutdown(); client.connectionPool.evictAll() }
    }

    @Test fun readyServiceReceivesOneImageAfterTheProbe() = runBlocking {
        val methods = mutableListOf<String>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request(); methods += request.method
            val body = if (request.method == "GET") """{"available":true,"pipeline":"${ScannerServerGeometry.PIPELINE}"}"""
            else {
                assertTrue(request.body?.contentType().toString().startsWith("multipart/form-data"))
                """{"schemaVersion":1,"pipeline":"${ScannerServerGeometry.PIPELINE}","image":{"width":100,"height":200},"detections":[],"timings":{"proposalMs":1,"refinementMs":0,"totalMs":1},"models":{"proposalSha256":"${ScannerServerGeometry.PROPOSAL_SHA}","refinerSha256":"${ScannerServerGeometry.REFINER_SHA}"},"printedOrientationKnown":false}"""
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        try {
            val geometry = ScannerGeometryTransport.fetch(RemoteServiceFactory(client).create("https://contract.test"),
                "Bearer test-token", byteArrayOf(1, 2, 3), 100, 200)
            assertNotNull(geometry)
            assertEquals(listOf("GET", "POST"), methods)
        } finally { client.dispatcher.executorService.shutdown(); client.connectionPool.evictAll() }
    }
}
