package com.patrickdd.admin.service

import com.patrickdd.admin.model.User
import com.patrickdd.admin.repository.UserRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.InjectMocks
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.never
import org.mockito.kotlin.times
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.LocalDateTime

@ExtendWith(MockitoExtension::class)
class OtpServiceTest {

    @Mock
    private lateinit var userRepository: UserRepository

    @Mock
    private lateinit var emailService: EmailService

    @InjectMocks
    private lateinit var otpService: OtpService

    private fun testUser(
        otp: String? = null,
        otpExpiryDate: LocalDateTime? = null,
        otpFailedAttempts: Int = 0
    ) = User(
        id = 1L,
        username = "admin",
        email = "admin@example.com",
        password = "encoded-password",
        otp = otp,
        otpExpiryDate = otpExpiryDate,
        otpFailedAttempts = otpFailedAttempts
    )

    @Test
    fun `generateAndSendOtp generates 6-digit code resets failed attempts and sends email`() {
        val user = testUser(otp = "000000", otpFailedAttempts = 3)

        otpService.generateAndSendOtp(user)

        val generatedOtp = user.otp
        assertNotNull(generatedOtp)
        assertTrue(generatedOtp!!.matches(Regex("^[1-9][0-9]{5}$")), "Expected 6-digit OTP in 100000..999999, got $generatedOtp")
        assertNotNull(user.otpExpiryDate)
        assertTrue(user.otpExpiryDate!!.isAfter(LocalDateTime.now().plusMinutes(9)))
        assertEquals(0, user.otpFailedAttempts)

        verify(userRepository).save(user)
        verify(emailService).sendOtpEmail("admin@example.com", generatedOtp)
    }

    @Test
    fun `verifyOtp succeeds with valid code and clears otp state`() {
        val user = testUser(
            otp = "654321",
            otpExpiryDate = LocalDateTime.now().plusMinutes(5),
            otpFailedAttempts = 2
        )
        whenever(userRepository.findByUsername("admin")).thenReturn(user)

        val result = otpService.verifyOtp("admin", "654321")

        assertTrue(result)
        assertNull(user.otp)
        assertNull(user.otpExpiryDate)
        assertEquals(0, user.otpFailedAttempts)
        verify(userRepository).save(user)
    }

    @Test
    fun `verifyOtp returns false when user is not found`() {
        whenever(userRepository.findByUsername("unknown")).thenReturn(null)

        val result = otpService.verifyOtp("unknown", "123456")

        assertFalse(result)
        verify(userRepository, never()).save(org.mockito.kotlin.any())
    }

    @Test
    fun `verifyOtp returns false without saving when no otp is present`() {
        val user = testUser(otp = null, otpExpiryDate = null, otpFailedAttempts = 0)
        whenever(userRepository.findByUsername("admin")).thenReturn(user)

        val result = otpService.verifyOtp("admin", "123456")

        assertFalse(result)
        verify(userRepository, never()).save(user)
    }

    @Test
    fun `verifyOtp returns false and clears state when otp is expired`() {
        val user = testUser(
            otp = "654321",
            otpExpiryDate = LocalDateTime.now().minusMinutes(1),
            otpFailedAttempts = 2
        )
        whenever(userRepository.findByUsername("admin")).thenReturn(user)

        val result = otpService.verifyOtp("admin", "654321")

        assertFalse(result)
        assertNull(user.otp)
        assertNull(user.otpExpiryDate)
        assertEquals(0, user.otpFailedAttempts)
        verify(userRepository).save(user)
    }

    @Test
    fun `verifyOtp invalidates otp after 5 failed attempts`() {
        val validOtp = "654321"
        val user = testUser(
            otp = validOtp,
            otpExpiryDate = LocalDateTime.now().plusMinutes(5),
            otpFailedAttempts = 0
        )
        whenever(userRepository.findByUsername("admin")).thenReturn(user)

        for (attempt in 1 until OtpService.MAX_OTP_ATTEMPTS) {
            assertFalse(otpService.verifyOtp("admin", "000000"))
            assertEquals(attempt, user.otpFailedAttempts)
            assertEquals(validOtp, user.otp)
            assertNotNull(user.otpExpiryDate)
        }

        // 5th failed attempt invalidates the OTP
        assertFalse(otpService.verifyOtp("admin", "000000"))
        assertNull(user.otp)
        assertNull(user.otpExpiryDate)
        assertEquals(0, user.otpFailedAttempts)

        // Subsequent attempt with the previously valid OTP must fail
        assertFalse(otpService.verifyOtp("admin", validOtp))
        verify(userRepository, times(OtpService.MAX_OTP_ATTEMPTS)).save(user)
    }
}
